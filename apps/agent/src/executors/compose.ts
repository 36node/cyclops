import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Snapshot, Workload } from "@repo/agent-protocol";

import { run, runOrThrow } from "../exec";
import type { Executor } from "./types";

type ComposeExecutorOptions = {
  /** 项目文件目录。agent 在容器里运行时，宿主上必须是同一路径（bind mount 由宿主 daemon 解析） */
  workdir: string;
};

type ComposeContainer = { Service: string; State: string; Health?: string };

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

export function createComposeExecutor(
  options: ComposeExecutorOptions
): Executor {
  const projectDir = (project: string) =>
    join(options.workdir, "projects", project);

  return {
    type: "compose",

    async deploy(target, log) {
      if (target.type !== "compose") {
        throw new Error("compose 执行器只能部署 compose 目标");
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
      if (target.type !== "compose") {
        throw new Error("compose 执行器只能卸载 compose 目标");
      }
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
      if (target.type !== "compose") {
        throw new Error("compose 执行器只能查询 compose 目标");
      }
      const ps = await run("docker", [
        "compose",
        "-p",
        target.project,
        "ps",
        "--all",
        "--format",
        "json",
      ]);
      if (ps.code !== 0) {
        throw new Error(`docker compose ps 失败: ${ps.stderr.trim()}`);
      }

      const byService = new Map<string, Workload>();
      for (const container of parsePs(ps.stdout)) {
        const workload = byService.get(container.Service) ?? {
          name: container.Service,
          kind: "Service",
          ready: 0,
          desired: 0,
        };
        workload.desired += 1;
        if (isContainerReady(container)) {
          workload.ready += 1;
        }
        byService.set(container.Service, workload);
      }

      const workloads = [...byService.values()];
      return { installed: workloads.length > 0, workloads };
    },
  };
}
