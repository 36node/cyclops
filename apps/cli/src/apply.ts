import { readFileSync, writeFileSync } from "node:fs";
import { type ParseArgsOptionsConfig, parseArgs } from "node:util";

import { isReady } from "@repo/agent-protocol";

import { type ApiConfig, ApiError, api } from "./api";
import { describeSnapshot, waitForDeployment } from "./wait";

/**
 * cyclops apply：用个人令牌按「集群 + 命名空间 + 名称」创建或更新应用并部署
 * （docs/plans/2026-12-07-ci-deploy-ui-apps.md）。
 */

type ValuesChange = {
  path: string;
  from: unknown;
  to: unknown;
  overridden?: boolean;
  set?: boolean;
};

type ApplyResponse = {
  status: "deployed" | "unchanged" | "saved";
  created: boolean;
  app: {
    id: string;
    name: string;
    cluster: string;
    namespace: string;
    release: string;
  };
  deploymentId: string | null;
  revision: string | null;
  chartVersion: string | null;
  changes: ValuesChange[];
};

type RemoveResponse = {
  status: "uninstalling" | "deleted" | "not-found";
  deploymentId: string | null;
  /** 带了 deleteNamespace 时：deleted 已删；kept 不是派生的命名空间或者里面还有别的应用 */
  namespace?: "deleted" | "kept" | null;
};

/** 写给 CI 的结果 */
type ApplyResult = {
  status:
    | "succeeded"
    | "failed"
    | "timeout"
    | "pending"
    | "unchanged"
    | "saved"
    | "blocked"
    | "deleted"
    | "not-found";
  id: string | null;
  revision: string | null;
  chartVersion: string | null;
  appUrl: string | null;
  error: string | null;
  /** --delete-namespace 时命名空间的结果 */
  namespace: "deleted" | "kept" | null;
};

/** 结果已经写进结果文件的失败 */
class DeployFailed extends Error {}

const IDLE_POLL_MS = 10_000;
const IDLE_TIMEOUT_MS = 10 * 60_000;

const sleep = (ms: number) =>
  new Promise((done) => {
    setTimeout(done, ms);
  });

function parseSet(lines: string[]): Record<string, string> {
  const set: Record<string, string> = {};
  for (const line of lines) {
    const index = line.indexOf("=");
    if (index <= 0) {
      throw new Error(`--set 要写成 key=value，收到：${line}`);
    }
    set[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  return set;
}

/** 有进行中的部署时，等它结束再试（--no-wait-for-idle 时直接失败） */
async function withIdleRetry<T>(
  waitForIdle: boolean,
  call: () => Promise<T>
): Promise<T> {
  const deadline = Date.now() + IDLE_TIMEOUT_MS;
  for (;;) {
    try {
      return await call();
    } catch (error) {
      const busy =
        error instanceof ApiError && error.code === "DEPLOYMENT_IN_PROGRESS";
      if (!(busy && waitForIdle) || Date.now() >= deadline) {
        throw error;
      }
      console.log("这个应用有一次部署还没结束，10 秒后重试");
      await sleep(IDLE_POLL_MS);
    }
  }
}

function printChanges(changes: ValuesChange[]) {
  for (const change of changes) {
    const to = change.to === undefined ? "（删除）" : JSON.stringify(change.to);
    const note = change.overridden ? "（覆盖了界面上的修改）" : "";
    console.log(
      `  ${change.path}: ${JSON.stringify(change.from) ?? "（无）"} → ${to}${note}`
    );
  }
}

const EMPTY: ApplyResult = {
  status: "failed",
  id: null,
  revision: null,
  chartVersion: null,
  appUrl: null,
  error: null,
  namespace: null,
};

const OPTIONS = {
  cluster: { type: "string" },
  namespace: { type: "string" },
  name: { type: "string" },
  repository: { type: "string" },
  chart: { type: "string" },
  "chart-version": { type: "string" },
  "values-file": { type: "string" },
  set: { type: "string", multiple: true, default: [] },
  action: { type: "string", default: "deploy" },
  "delete-namespace": { type: "boolean", default: false },
  "no-wait": { type: "boolean", default: false },
  "no-wait-for-idle": { type: "boolean", default: false },
  "source-sha": { type: "string" },
  "source-ref": { type: "string" },
  "source-run-url": { type: "string" },
  "result-file": { type: "string" },
} as const satisfies ParseArgsOptionsConfig;

type Flags = ReturnType<typeof parseFlags>;

function parseFlags(argv: string[]) {
  const { values: flags } = parseArgs({ args: argv, options: OPTIONS });
  const repository = flags.repository || process.env.GITHUB_REPOSITORY;
  if (!(flags.cluster && flags.name && repository)) {
    throw new Error("apply 需要 --cluster、--name、--repository");
  }
  if (!["deploy", "create-only", "delete"].includes(flags.action)) {
    throw new Error(
      `--action 只能是 deploy、create-only、delete，收到 ${flags.action}`
    );
  }
  if (flags["delete-namespace"] && flags.action !== "delete") {
    throw new Error("--delete-namespace 只能和 --action delete 一起用");
  }
  return {
    ...flags,
    cluster: flags.cluster,
    name: flags.name,
    repository,
  };
}

/** 一次 apply 共用的东西 */
type Context = {
  config: ApiConfig;
  flags: Flags;
  locator: Record<string, string | undefined>;
  where: string;
  waitForIdle: boolean;
  writeResult: (result: ApplyResult) => void;
};

export async function apply(config: ApiConfig, argv: string[]) {
  const flags = parseFlags(argv);
  const ctx: Context = {
    config,
    flags,
    locator: {
      cluster: flags.cluster,
      namespace: flags.namespace || undefined,
      name: flags.name,
      repository: flags.repository,
    },
    where: `${flags.cluster}/${flags.namespace ?? "（令牌主人的 u-<账号>）"}/${flags.name}`,
    waitForIdle: !flags["no-wait-for-idle"],
    writeResult: (result) => {
      if (flags["result-file"]) {
        writeFileSync(flags["result-file"], `${JSON.stringify(result)}\n`);
      }
    },
  };

  try {
    await (flags.action === "delete" ? remove(ctx) : deploy(ctx));
  } catch (error) {
    if (error instanceof ApiError && error.code === "APP_REPOSITORY_MISMATCH") {
      ctx.writeResult({ ...EMPTY, status: "blocked", error: error.message });
    } else if (!(error instanceof DeployFailed)) {
      ctx.writeResult({
        ...EMPTY,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    throw error;
  }
}

function requestBody(ctx: Context) {
  const { flags } = ctx;
  return {
    ...ctx.locator,
    chartRef: flags.chart || undefined,
    chartVersion: flags["chart-version"] || undefined,
    values: flags["values-file"]
      ? readFileSync(flags["values-file"], "utf8")
      : undefined,
    set: parseSet(flags.set),
    source: {
      sha: flags["source-sha"] || undefined,
      ref: flags["source-ref"] || undefined,
      runUrl: flags["source-run-url"] || undefined,
    },
    mode: flags.action,
  };
}

async function deploy(ctx: Context) {
  const { config } = ctx;
  const body = requestBody(ctx);
  const response = await withIdleRetry(ctx.waitForIdle, () =>
    api<ApplyResponse>(config, "POST", "/api/deploy/apps/apply", body)
  );
  const appUrl = `${config.url}/apps/${response.app.id}`;
  const base = {
    ...EMPTY,
    revision: response.revision,
    chartVersion: response.chartVersion,
    appUrl,
  };
  console.log(
    `${response.created ? "已创建" : "已找到"}应用 ${response.app.namespace}/${response.app.name}（${appUrl}）`
  );
  printChanges(response.changes);

  if (response.status !== "deployed" || !response.deploymentId) {
    const unchanged = response.status === "unchanged";
    console.log(
      unchanged
        ? `chart ${response.chartVersion} 和 values 都和在跑的一样，没有部署`
        : "只保存了应用，没有部署"
    );
    ctx.writeResult({ ...base, status: unchanged ? "unchanged" : "saved" });
    return;
  }

  console.log(
    `部署 ${response.revision}（chart ${response.chartVersion}，${response.deploymentId}）`
  );
  if (ctx.flags["no-wait"]) {
    ctx.writeResult({ ...base, status: "pending", id: response.deploymentId });
    return;
  }
  const final = await waitForDeployment(config, response.deploymentId);
  ctx.writeResult({
    ...base,
    status: final.status,
    id: final.id,
    error: final.error,
  });
  if (final.status !== "succeeded") {
    throw new DeployFailed(`部署 ${final.status}: ${final.error ?? ""}`);
  }
  const ready = final.snapshot ? isReady(final.snapshot) : false;
  console.log(
    `部署成功：${describeSnapshot(final.snapshot)}${ready ? "" : "（工作负载还在启动）"}`
  );
}

async function remove(ctx: Context) {
  const { config, locator, where } = ctx;
  // 两段式删除的两次调用都带上；cyclops 在应用已卸载的那一次删命名空间
  const body = {
    ...locator,
    ...(ctx.flags["delete-namespace"] && { deleteNamespace: true }),
  };
  const call = () =>
    withIdleRetry(ctx.waitForIdle, () =>
      api<RemoveResponse>(config, "DELETE", "/api/deploy/apps/apply", body)
    );
  let response = await call();
  if (response.status === "uninstalling" && response.deploymentId) {
    console.log(`卸载 ${where}（${response.deploymentId}）`);
    const final = await waitForDeployment(config, response.deploymentId);
    if (final.status !== "succeeded") {
      ctx.writeResult({
        ...EMPTY,
        status: final.status,
        id: final.id,
        error: final.error,
      });
      throw new DeployFailed(`卸载 ${final.status}: ${final.error ?? ""}`);
    }
    response = await call();
  }
  const namespace = response.namespace ?? null;
  if (namespace === "deleted") {
    console.log(
      `已删除命名空间 ${ctx.flags.namespace ?? ""}（集群里在后台清理）`
    );
  } else if (namespace === "kept") {
    console.log("命名空间保留：它不是从模式派生的，或者里面还有别的应用");
  }
  if (response.status === "not-found") {
    console.log(`${where} 不存在，不需要删除`);
    ctx.writeResult({ ...EMPTY, status: "not-found", namespace });
    return;
  }
  console.log(`已删除 ${where}`);
  ctx.writeResult({ ...EMPTY, status: "deleted", namespace });
}
