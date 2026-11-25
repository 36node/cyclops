import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Snapshot, Target, Workload } from "@repo/agent-protocol";

import { run, runOrThrow } from "../exec";
import {
  type Executor,
  type LogsOptions,
  NotInTargetError,
  UnsupportedError,
} from "./types";

type ComposeExecutorOptions = {
  /** 项目文件目录。agent 在容器里运行时，宿主上必须是同一路径（bind mount 由宿主 daemon 解析） */
  workdir: string;
};

type ComposeTarget = Extract<Target, { type: "compose" }>;

type ComposeContainer = {
  Name: string;
  Service: string;
  State: string;
  Health?: string;
  Image?: string;
  Status?: string;
};

type DockerInspect = {
  Name?: string;
  RestartCount?: number;
  Config?: { Image?: string; Labels?: Record<string, string> };
  State?: {
    Status?: string;
    StartedAt?: string;
    FinishedAt?: string;
    ExitCode?: number;
    Error?: string;
    Health?: {
      Status?: string;
      Log?: { ExitCode?: number; Output?: string }[];
    };
  };
  Mounts?: { Type?: string; Source?: string; Destination?: string }[];
  NetworkSettings?: { Ports?: Record<string, unknown> };
};

function formatEnvFile(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join("\n");
}

/** `docker compose ps --format json` 新版每行一个对象，旧版是一个数组 */
function parsePs(stdout: string): ComposeContainer[] {
  const text = stdout.trim();
  if (!text) {
    return [];
  }
  if (text.startsWith("[")) {
    return JSON.parse(text) as ComposeContainer[];
  }
  return text.split("\n").map((line) => JSON.parse(line) as ComposeContainer);
}

function isContainerReady(container: ComposeContainer): boolean {
  return (
    container.State === "running" &&
    (!container.Health || container.Health === "healthy")
  );
}

function assertCompose(target: Target): asserts target is ComposeTarget {
  if (target.type !== "compose") {
    throw new UnsupportedError("compose 执行器只能处理 compose 目标");
  }
}

const LEADING_SLASH = /^\//;

function healthLines(health: NonNullable<DockerInspect["State"]>["Health"]) {
  if (!health) {
    return [];
  }
  const lines = [`Health:    ${health.Status ?? ""}`];
  const last = health.Log?.at(-1);
  if (last?.Output) {
    lines.push(`  last check (exit ${last.ExitCode}): ${last.Output.trim()}`);
  }
  return lines;
}

function exitLines(state: DockerInspect["State"]) {
  const lines: string[] = [];
  if (state?.Status !== "running") {
    lines.push(
      `Finished:  ${state?.FinishedAt ?? ""}`,
      `ExitCode:  ${state?.ExitCode ?? ""}`
    );
  }
  if (state?.Error) {
    lines.push(`Error:     ${state.Error}`);
  }
  return lines;
}

/** 给人看的容器摘要。不输出环境变量：里面可能有密钥 */
function summarize(info: DockerInspect): string {
  const ports = Object.keys(info.NetworkSettings?.Ports ?? {});
  return [
    `Name:      ${info.Name?.replace(LEADING_SLASH, "") ?? ""}`,
    `Image:     ${info.Config?.Image ?? ""}`,
    `Status:    ${info.State?.Status ?? ""}`,
    `Started:   ${info.State?.StartedAt ?? ""}`,
    `Restarts:  ${info.RestartCount ?? 0}`,
    ...exitLines(info.State),
    ...healthLines(info.State?.Health),
    ...(ports.length > 0 ? [`Ports:     ${ports.join(", ")}`] : []),
    ...(info.Mounts ?? []).map(
      (mount) =>
        `Mount:     ${mount.Source ?? ""} → ${mount.Destination ?? ""} (${mount.Type ?? ""})`
    ),
  ].join("\n");
}

export function createComposeExecutor(
  options: ComposeExecutorOptions
): Executor {
  const projectDir = (project: string) =>
    join(options.workdir, "projects", project);

  async function ps(target: ComposeTarget): Promise<ComposeContainer[]> {
    const result = await run("docker", [
      "compose",
      "-p",
      target.project,
      "ps",
      "--all",
      "--format",
      "json",
    ]);
    if (result.code !== 0) {
      throw new Error(`docker compose ps 失败: ${result.stderr.trim()}`);
    }
    return parsePs(result.stdout);
  }

  async function assertService(target: ComposeTarget, service: string) {
    const containers = await ps(target);
    if (!containers.some((container) => container.Service === service)) {
      throw new NotInTargetError("服务", service);
    }
  }

  async function assertInstance(target: ComposeTarget, instance: string) {
    const containers = await ps(target);
    if (!containers.some((container) => container.Name === instance)) {
      throw new NotInTargetError("实例", instance);
    }
  }

  function logArgs(logOptions: LogsOptions): string[] {
    const args = ["--timestamps", "--tail", String(logOptions.tail)];
    if (logOptions.sinceTime) {
      args.push("--since", logOptions.sinceTime);
    }
    if (logOptions.followSeconds > 0) {
      args.push("--follow");
    }
    return args;
  }

  return {
    type: "compose",

    async deploy(target, log) {
      if (target.type !== "compose") {
        throw new UnsupportedError("compose 执行器只能部署 compose 目标");
      }
      const dir = projectDir(target.project);
      await mkdir(dir, { recursive: true });
      const composeFile = join(dir, "compose.yaml");
      const envFile = join(dir, ".env");
      await writeFile(composeFile, target.compose);
      await writeFile(envFile, formatEnvFile(target.env), { mode: 0o600 });

      log(`docker compose -p ${target.project} up -d`);
      await runOrThrow(
        "docker",
        [
          "compose",
          "-p",
          target.project,
          "--project-directory",
          dir,
          "-f",
          composeFile,
          "--env-file",
          envFile,
          "up",
          "-d",
          "--remove-orphans",
        ],
        { onLine: log }
      );
    },

    async uninstall(target, log) {
      assertCompose(target);
      log(`docker compose -p ${target.project} down`);
      await runOrThrow(
        "docker",
        ["compose", "-p", target.project, "down", "--remove-orphans"],
        { onLine: log }
      );
      await rm(projectDir(target.project), { recursive: true, force: true });
    },

    /** cyclops 部署的 project 在工作目录下各有一个目录，卸载时删除 */
    async list() {
      const entries = await readdir(join(options.workdir, "projects"), {
        withFileTypes: true,
      }).catch(() => []);
      return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => ({ type: "compose" as const, project: entry.name }));
    },

    async status(target): Promise<Snapshot> {
      assertCompose(target);
      const byService = new Map<string, Workload>();
      for (const container of await ps(target)) {
        const workload = byService.get(container.Service) ?? {
          name: container.Service,
          kind: "Service",
          ready: 0,
          desired: 0,
          instances: [],
        };
        const ready = isContainerReady(container);
        workload.desired += 1;
        if (ready) {
          workload.ready += 1;
        }
        workload.instances.push({
          name: container.Name,
          status: container.Health
            ? `${container.State} (${container.Health})`
            : container.State,
          ready,
          restarts: 0,
          image: container.Image,
          startedAt: container.Status,
        });
        byService.set(container.Service, workload);
      }

      const workloads = [...byService.values()];
      return { installed: workloads.length > 0, workloads };
    },

    async logs(target, logOptions, onLine) {
      assertCompose(target);
      const runOptions = {
        onLine,
        discardOutput: true,
        stopAfterMs:
          logOptions.followSeconds > 0
            ? logOptions.followSeconds * 1000
            : undefined,
      };

      if (logOptions.instance) {
        await assertInstance(target, logOptions.instance);
        await runOrThrow(
          "docker",
          ["logs", ...logArgs(logOptions), logOptions.instance],
          runOptions
        );
        return;
      }

      if (logOptions.service) {
        await assertService(target, logOptions.service);
      }
      await runOrThrow(
        "docker",
        [
          "compose",
          "-p",
          target.project,
          "logs",
          "--no-color",
          ...logArgs(logOptions),
          ...(logOptions.service ? [logOptions.service] : []),
        ],
        runOptions
      );
    },

    async describe(target, instance) {
      assertCompose(target);
      await assertInstance(target, instance);
      const { stdout } = await runOrThrow("docker", ["inspect", instance]);
      const [info] = JSON.parse(stdout) as DockerInspect[];
      return info ? summarize(info) : "";
    },

    async restart(target, service, log) {
      assertCompose(target);
      await assertService(target, service);
      await runOrThrow(
        "docker",
        ["compose", "-p", target.project, "restart", service],
        { onLine: log }
      );
    },

    async scale(target, service, replicas, log) {
      assertCompose(target);
      await assertService(target, service);
      if (replicas > 1) {
        throw new UnsupportedError("compose 服务只支持停止（0）和启动（1）");
      }
      await runOrThrow(
        "docker",
        [
          "compose",
          "-p",
          target.project,
          replicas === 0 ? "stop" : "start",
          service,
        ],
        { onLine: log }
      );
    },

    suspend() {
      return Promise.reject(
        new UnsupportedError("compose 应用没有 CronJob，不支持暂停 / 恢复")
      );
    },
  };
}
