import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { isReady, type Snapshot } from "@repo/agent-protocol";

import { type ApiConfig, ApiError, api, loadApiConfig } from "./api";
import {
  addProfileAlias,
  readBundle,
  setValue,
  toChartVersion,
} from "./bundle";
import { secret } from "./secret";

const USAGE = `cyclops：把应用仓库的 .cyclops/ 发布到 cyclops 并部署

  cyclops release --version <v> [--dir .] [--set key=value ...]
                  [--alias <新 profile>=<已有 profile> ...]
                  [--registry <host>] [--pull-registry <host>] [--plain-http]
      读取 .cyclops/，helm 应用会打包 chart 推到 OCI registry，然后登记版本。
      --alias 把一个 profile 复制成另一个名字，用于按 PR 动态生成的预览环境：
      --alias pr-123=preview 之后可以 deploy --profile pr-123（release / namespace 是 <id>-pr-123）

  cyclops deploy --app <id> --cluster <集群 id> --profile <profile>
                 [--version <v>] [--uninstall [--if-deployed]] [--no-wait]
                 [--result-file <路径>]
      把版本部署到集群（默认用最新版本，默认等待结果）。--env 是 --cluster 的旧名字，仍然可用
      --if-deployed：卸载一个从没部署过的 profile 时不算失败（清理 PR 预览时用）
      --result-file：把部署 id、版本和结果写成 JSON 文件，给 CI 读

  cyclops secret list   --app <id> --cluster <集群 id> --profile <profile>
  cyclops secret set    --app <id> --cluster <集群 id> --profile <profile> --name <变量名>
  cyclops secret delete --app <id> --cluster <集群 id> --profile <profile> (--name <变量名> ... | --all)
      应用的 Secret。set 从标准输入读值，在本机用目标集群的公钥加密后提交：
      cyclops 只转发密文，值只保存在目标集群里。用法：printf '%s' "$VALUE" | cyclops secret set ...

  cyclops clusters
      列出集群和 agent 在线状态（旧名字 envs 仍然可用）

环境变量：CYCLOPS_URL、CYCLOPS_TOKEN；CYCLOPS_REGISTRY 可代替 --registry；
设置 CYCLOPS_REGISTRY_USERNAME / CYCLOPS_REGISTRY_PASSWORD 时会先登录 registry`;

type Deployment = {
  id: string;
  appId: string;
  version: string;
  environmentId: string;
  profile: string;
  action: string;
  status: "pending" | "succeeded" | "failed" | "timeout";
  error: string | null;
  snapshot: Snapshot | null;
  logs?: string[];
};

function helm(args: string[]) {
  execFileSync("helm", args, { stdio: ["ignore", "inherit", "inherit"] });
}

/** CI 里没有现成的 registry 登录状态时，用环境变量里的账号登录（密码走 stdin，不出现在参数里） */
function registryLogin(registry: string, plainHttp: boolean) {
  const username = process.env.CYCLOPS_REGISTRY_USERNAME;
  const password = process.env.CYCLOPS_REGISTRY_PASSWORD;
  if (!(username && password)) {
    return;
  }
  execFileSync(
    "helm",
    [
      "registry",
      "login",
      registry.split("/")[0] ?? registry,
      "--username",
      username,
      "--password-stdin",
      ...(plainHttp ? ["--plain-http"] : []),
    ],
    { input: password, stdio: ["pipe", "inherit", "inherit"] }
  );
}

/** 打包 chart 并推到 OCI registry，返回 agent 拉取时用的引用 */
function pushChart(options: {
  chartDir: string;
  appVersion: string;
  registry: string;
  pullRegistry: string;
  plainHttp: boolean;
}): { ref: string; version: string } {
  const chartVersion = toChartVersion(options.appVersion);
  registryLogin(options.registry, options.plainHttp);
  const out = mkdtempSync(join(tmpdir(), "cyclops-chart-"));
  try {
    helm([
      "package",
      options.chartDir,
      "--version",
      chartVersion,
      "--app-version",
      options.appVersion,
      "-d",
      out,
    ]);
    const archive = readdirSync(out).find((file) => file.endsWith(".tgz"));
    if (!archive) {
      throw new Error("helm package 没有生成 chart 包");
    }
    const chartName = archive.slice(0, -`-${chartVersion}.tgz`.length);
    helm([
      "push",
      join(out, archive),
      `oci://${options.registry}/charts`,
      ...(options.plainHttp ? ["--plain-http"] : []),
    ]);
    return {
      ref: `oci://${options.pullRegistry}/charts/${chartName}`,
      version: chartVersion,
    };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

async function release(config: ApiConfig, argv: string[]) {
  const { values: flags } = parseArgs({
    args: argv,
    options: {
      dir: { type: "string", default: "." },
      version: { type: "string" },
      set: { type: "string", multiple: true, default: [] },
      alias: { type: "string", multiple: true, default: [] },
      registry: { type: "string", default: process.env.CYCLOPS_REGISTRY },
      "pull-registry": {
        type: "string",
        default: process.env.CYCLOPS_REGISTRY_PULL,
      },
      "plain-http": { type: "boolean", default: false },
    },
  });
  if (!flags.version) {
    throw new Error("release 需要 --version");
  }

  const repoDir = resolve(flags.dir);
  const bundle = readBundle(repoDir);
  for (const assignment of flags.set) {
    setValue(bundle.values, assignment);
  }
  for (const alias of flags.alias) {
    addProfileAlias(bundle.profiles, alias);
  }

  let chart: { ref: string; version: string } | undefined;
  if (bundle.manifest.type === "helm") {
    if (!flags.registry) {
      throw new Error("helm 应用需要 --registry（或 CYCLOPS_REGISTRY）");
    }
    chart = pushChart({
      chartDir: resolve(repoDir, bundle.manifest.chart ?? ""),
      appVersion: flags.version,
      registry: flags.registry,
      pullRegistry: flags["pull-registry"] ?? flags.registry,
      plainHttp: flags["plain-http"],
    });
  }

  const result = await api<{ release: { appId: string; version: string } }>(
    config,
    "POST",
    "/api/deploy/releases",
    { ...bundle, version: flags.version, chart }
  );
  console.log(
    `已发布 ${result.release.appId}@${result.release.version}（profile: ${Object.keys(bundle.profiles).join(", ")}）`
  );
}

function describeSnapshot(snapshot: Snapshot | null): string {
  if (!snapshot?.installed) {
    return "未安装";
  }
  return snapshot.workloads
    .map((w) => `${w.kind}/${w.name} ${w.ready}/${w.desired}`)
    .join(", ");
}

async function waitForDeployment(
  config: ApiConfig,
  id: string
): Promise<Deployment> {
  let printed = 0;
  let settled = false;
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    const { deployment } = await api<{ deployment: Deployment }>(
      config,
      "GET",
      `/api/deploy/deployments/${id}`
    );
    for (const line of (deployment.logs ?? []).slice(printed)) {
      console.log(`  | ${line}`);
    }
    printed = deployment.logs?.length ?? printed;
    if (deployment.status !== "pending") {
      if (settled) {
        return deployment;
      }
      // 结果可能比最后几行输出先到，再取一次把日志补齐
      settled = true;
    }
    await new Promise((done) => setTimeout(done, settled ? 500 : 1000));
  }
  throw new Error("等待部署结果超时");
}

/** 写给 CI 的结果。status 比部署记录多两种：not-deployed（没有可卸载的）、pending（没有等结果） */
type DeployResult = {
  id: string | null;
  version: string | null;
  status: Deployment["status"] | "not-deployed";
  error: string | null;
};

function writeResult(path: string | undefined, result: DeployResult) {
  if (path) {
    writeFileSync(path, `${JSON.stringify(result)}\n`);
  }
}

function toResult(deployment: Deployment): DeployResult {
  return {
    id: deployment.id,
    version: deployment.version,
    status: deployment.status,
    error: deployment.error,
  };
}

async function deploy(config: ApiConfig, argv: string[]) {
  const { values: flags } = parseArgs({
    args: argv,
    options: {
      app: { type: "string" },
      cluster: { type: "string" },
      // --cluster 的旧名字
      env: { type: "string" },
      profile: { type: "string" },
      version: { type: "string" },
      uninstall: { type: "boolean", default: false },
      "if-deployed": { type: "boolean", default: false },
      "no-wait": { type: "boolean", default: false },
      "result-file": { type: "string" },
    },
  });
  const cluster = flags.cluster ?? flags.env;
  if (!(flags.app && cluster && flags.profile)) {
    throw new Error("deploy 需要 --app、--cluster、--profile");
  }
  const resultFile = flags["result-file"];

  let deployment: Deployment;
  try {
    ({ deployment } = await api<{ deployment: Deployment }>(
      config,
      "POST",
      "/api/deploy/deployments",
      {
        appId: flags.app,
        environmentId: cluster,
        profile: flags.profile,
        version: flags.version,
        action: flags.uninstall ? "uninstall" : "deploy",
      }
    ));
  } catch (error) {
    const neverDeployed =
      flags.uninstall &&
      flags["if-deployed"] &&
      error instanceof ApiError &&
      error.code === "TARGET_NOT_DEPLOYED";
    if (!neverDeployed) {
      throw error;
    }
    console.log(
      `${flags.app} 在 ${cluster}/${flags.profile} 上没有部署过，不需要卸载`
    );
    writeResult(resultFile, {
      id: null,
      version: null,
      status: "not-deployed",
      error: null,
    });
    return;
  }
  console.log(
    `${deployment.action} ${deployment.appId}@${deployment.version} → ${deployment.environmentId}/${deployment.profile}（${deployment.id}）`
  );
  if (flags["no-wait"]) {
    writeResult(resultFile, toResult(deployment));
    return;
  }

  const final = await waitForDeployment(config, deployment.id);
  writeResult(resultFile, toResult(final));
  if (final.status !== "succeeded") {
    throw new Error(`${final.action} ${final.status}: ${final.error ?? ""}`);
  }
  const ready = final.snapshot ? isReady(final.snapshot) : false;
  console.log(
    `${final.action} 成功：${describeSnapshot(final.snapshot)}${
      final.action === "deploy" && !ready ? "（工作负载还在启动）" : ""
    }`
  );
}

async function clusters(config: ApiConfig) {
  const { environments } = await api<{
    environments: { id: string; type: string; online: boolean }[];
  }>(config, "GET", "/api/deploy/environments");
  for (const environment of environments) {
    console.log(
      `${environment.id}\t${environment.type}\t${environment.online ? "online" : "offline"}`
    );
  }
}

async function main() {
  const [command, ...argv] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") {
    console.log(USAGE);
    return;
  }

  const config = loadApiConfig();
  if (command === "release") {
    await release(config, argv);
  } else if (command === "deploy") {
    await deploy(config, argv);
  } else if (command === "secret") {
    await secret(config, argv);
  } else if (command === "clusters" || command === "envs") {
    await clusters(config);
  } else {
    throw new Error(`未知命令 ${command}\n\n${USAGE}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
