import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  HelmDeployTarget,
  Instance,
  Snapshot,
  Target,
  Workload,
} from "@repo/agent-protocol";
import { chartLocation, pickChartVersions } from "@repo/agent-protocol";
import { parseAllDocuments } from "yaml";
import z from "zod";

import { run, runOrThrow } from "../exec";
import { AGENT_LABEL, DEFAULT_AGENT_ID } from "./agent-label";
import { createAppResourceStore } from "./app-resources";
import { mergeByTime } from "./log-merge";
import { createNamespaceSecretStore } from "./namespace-secrets";
import { listRegistryTags } from "./registry-tags";
import { createSecretStore } from "./secrets";
import {
  ChartPolicyError,
  type Executor,
  ForeignReleaseError,
  type LogsOptions,
  NotInTargetError,
  OtherAgentReleaseError,
  UnsupportedError,
} from "./types";

/** cyclops 部署的 release 都带这个标签，agent 据此发现自己管理的目标（不需要本地状态） */
const WHITESPACE = /\s+/;
const MANAGED_LABEL = "cyclops.36node.com/managed=true";

export { DEFAULT_AGENT_ID } from "./agent-label";

/** 部署时打在 release 上的标签 */
export function releaseLabels(agentId: string, appId?: string): string {
  return `${MANAGED_LABEL},${AGENT_LABEL}=${agentId}${appId ? `,cyclops.36node.com/app=${appId}` : ""}`;
}

/** 选出这个 agent 管理的 release：满足任意一个 selector 即可 */
export function ownedSelectors(agentId: string): string[] {
  const own = releaseLabels(agentId);
  return agentId === DEFAULT_AGENT_ID
    ? [own, `${MANAGED_LABEL},!${AGENT_LABEL}`]
    : [own];
}

const WORKLOAD_KINDS = new Set([
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "CronJob",
]);
const SCALABLE_KINDS = new Set(["Deployment", "StatefulSet"]);
const RESTARTABLE_KINDS = new Set(["Deployment", "StatefulSet", "DaemonSet"]);
const MAX_DESCRIBE_CHARS = 200_000;

type HelmExecutorOptions = {
  /** agent 的标识（它所在的 namespace），打在部署的 release 上 */
  agentId: string;
  /** 不在集群内运行时使用的 kube context；集群内留空，用 ServiceAccount */
  kubeContext?: string;
  plainHttp: boolean;
  /** agent 自己的仓库登录信息文件（集群的默认凭证），没配就没有 */
  registryConfigFile?: string;
  /** 计算 secretChecksum 用的密钥（取自 agent 的私钥）。没有密钥对时用随机值，重启后 Pod 会多重启一次 */
  secretChecksumKey: string;
};

type HelmTarget = Target;

type KubeWorkload = {
  kind: string;
  metadata: { name: string };
  spec?: {
    replicas?: number;
    schedule?: string;
    suspend?: boolean;
    selector?: { matchLabels?: Record<string, string> };
  };
  status?: {
    readyReplicas?: number;
    numberReady?: number;
    desiredNumberScheduled?: number;
  };
};

type KubeContainerStatus = {
  ready?: boolean;
  restartCount?: number;
  state?: {
    waiting?: { reason?: string };
    terminated?: { reason?: string };
  };
};

type KubePod = {
  metadata: {
    name: string;
    labels?: Record<string, string>;
    deletionTimestamp?: string;
  };
  spec?: { containers?: { image?: string }[] };
  status?: {
    phase?: string;
    startTime?: string;
    containerStatuses?: KubeContainerStatus[];
  };
};

function podStatus(pod: KubePod): string {
  if (pod.metadata.deletionTimestamp) {
    return "Terminating";
  }
  for (const container of pod.status?.containerStatuses ?? []) {
    const reason =
      container.state?.waiting?.reason ?? container.state?.terminated?.reason;
    if (reason && reason !== "Completed") {
      return reason;
    }
  }
  return pod.status?.phase ?? "Unknown";
}

function toInstance(pod: KubePod): Instance {
  const statuses = pod.status?.containerStatuses ?? [];
  return {
    name: pod.metadata.name,
    status: podStatus(pod),
    ready:
      pod.status?.phase === "Running" &&
      statuses.length > 0 &&
      statuses.every((container) => container.ready),
    restarts: statuses.reduce(
      (sum, container) => sum + (container.restartCount ?? 0),
      0
    ),
    image: pod.spec?.containers?.[0]?.image,
    startedAt: pod.status?.startTime,
  };
}

/** Pod 是否属于这个工作负载：按 selector 匹配；CronJob 按它创建的 Job 名前缀匹配 */
function belongsTo(pod: KubePod, workload: KubeWorkload): boolean {
  const labels = pod.metadata.labels ?? {};
  if (workload.kind === "CronJob") {
    const job = labels["batch.kubernetes.io/job-name"] ?? labels["job-name"];
    return job?.startsWith(`${workload.metadata.name}-`) ?? false;
  }
  const selector = workload.spec?.selector?.matchLabels;
  if (!selector || Object.keys(selector).length === 0) {
    return false;
  }
  return Object.entries(selector).every(
    ([key, value]) => labels[key] === value
  );
}

function toWorkload(item: KubeWorkload, pods: KubePod[]): Workload {
  const instances = pods.filter((pod) => belongsTo(pod, item)).map(toInstance);
  const base = { name: item.metadata.name, kind: item.kind, instances };

  if (item.kind === "CronJob") {
    return {
      ...base,
      ready: 0,
      desired: 0,
      schedule: item.spec?.schedule,
      suspended: item.spec?.suspend ?? false,
    };
  }
  if (item.kind === "DaemonSet") {
    return {
      ...base,
      ready: item.status?.numberReady ?? 0,
      desired: item.status?.desiredNumberScheduled ?? 0,
    };
  }
  return {
    ...base,
    ready: item.status?.readyReplicas ?? 0,
    desired: item.spec?.replicas ?? 1,
  };
}

type RenderedResource = {
  kind?: string;
  metadata?: { name?: string; namespace?: string };
};

/**
 * 部署前检查渲染结果（ADR-0004）。纯函数，方便测试。
 * namespacedKinds 是集群里命名空间级资源的 kind 集合。
 */
export function checkRendered(
  resources: RenderedResource[],
  target: { release: string; namespace: string },
  policy: { namespacedOnly: boolean; namePrefix: boolean },
  namespacedKinds: Set<string>
): string[] {
  const violations: string[] = [];
  for (const resource of resources) {
    const kind = resource.kind ?? "";
    const name = resource.metadata?.name ?? "";
    const label = `${kind}/${name}`;
    if (policy.namespacedOnly) {
      if (!namespacedKinds.has(kind)) {
        violations.push(`${label} 是集群级资源，只允许命名空间里的资源`);
        continue;
      }
      const namespace = resource.metadata?.namespace;
      if (namespace && namespace !== target.namespace) {
        violations.push(`${label} 写在别的命名空间 ${namespace} 里`);
      }
    }
    if (
      policy.namePrefix &&
      name !== target.release &&
      !name.startsWith(`${target.release}-`)
    ) {
      violations.push(`${label} 的名字没有以 ${target.release} 开头`);
    }
  }
  return violations;
}

const MAX_VIOLATIONS = 10;

export function createHelmExecutor(options: HelmExecutorOptions): Executor {
  const helmContext = options.kubeContext
    ? ["--kube-context", options.kubeContext]
    : [];
  const kubectlContext = options.kubeContext
    ? ["--context", options.kubeContext]
    : [];
  const resources = createAppResourceStore({
    kubectlContext,
    helmContext,
    agentId: options.agentId,
  });
  const secrets = createSecretStore({
    kubectlContext,
    checksumKey: options.secretChecksumKey,
  });
  const namespaceSecrets = createNamespaceSecretStore({
    kubectlContext,
    agentId: options.agentId,
    templateNamespace: options.agentId,
  });
  const kubectl = (namespace: string, args: string[]) => [
    ...kubectlContext,
    ...args,
    "-n",
    namespace,
  ];

  /** release 渲染出的工作负载引用（kind/name），从 helm manifest 解析 */
  async function manifestRefs(target: HelmTarget): Promise<string[]> {
    const { stdout } = await runOrThrow("helm", [
      ...helmContext,
      "get",
      "manifest",
      target.release,
      "-n",
      target.namespace,
    ]);
    const refs: string[] = [];
    for (const doc of parseAllDocuments(stdout)) {
      const resource = doc.toJS() as {
        kind?: string;
        metadata?: { name?: string };
      } | null;
      if (
        resource?.kind &&
        resource.metadata?.name &&
        WORKLOAD_KINDS.has(resource.kind)
      ) {
        refs.push(`${resource.kind.toLowerCase()}/${resource.metadata.name}`);
      }
    }
    return refs;
  }

  /** 目标当前的工作负载和它们的 Pod，都限定在 release 的 manifest 范围内 */
  async function loadWorkloads(
    target: HelmTarget
  ): Promise<{ items: KubeWorkload[]; pods: KubePod[] }> {
    const refs = await manifestRefs(target);
    if (refs.length === 0) {
      return { items: [], pods: [] };
    }
    const [workloads, pods] = await Promise.all([
      runOrThrow(
        "kubectl",
        kubectl(target.namespace, ["get", ...refs, "-o", "json"])
      ),
      runOrThrow(
        "kubectl",
        kubectl(target.namespace, ["get", "pods", "-o", "json"])
      ),
    ]);
    const parsed = JSON.parse(workloads.stdout) as
      | KubeWorkload
      | { items: KubeWorkload[] };
    return {
      items: "items" in parsed ? parsed.items : [parsed],
      pods: (JSON.parse(pods.stdout) as { items: KubePod[] }).items,
    };
  }

  async function findWorkload(
    target: HelmTarget,
    service: string
  ): Promise<{ workload: KubeWorkload; pods: KubePod[] }> {
    const { items, pods } = await loadWorkloads(target);
    const workload = items.find((item) => item.metadata.name === service);
    if (!workload) {
      throw new NotInTargetError("服务", service);
    }
    return { workload, pods: pods.filter((pod) => belongsTo(pod, workload)) };
  }

  async function assertInstance(target: HelmTarget, instance: string) {
    const { items, pods } = await loadWorkloads(target);
    const owned = pods.some(
      (pod) =>
        pod.metadata.name === instance &&
        items.some((item) => belongsTo(pod, item))
    );
    if (!owned) {
      throw new NotInTargetError("实例", instance);
    }
  }

  function logArgs(logOptions: LogsOptions): string[] {
    const args = [
      "--all-containers",
      "--timestamps",
      `--tail=${logOptions.tail}`,
    ];
    if (logOptions.sinceTime) {
      args.push(`--since-time=${logOptions.sinceTime}`);
    }
    if (logOptions.followSeconds > 0) {
      args.push("--follow");
    }
    return args;
  }

  /**
   * 同名 release 已经存在、但不是 cyclops 部署的（没有管理标签）时拒绝操作：
   * 不接管、也不卸载别的工具装的 release。要接管，由人给它打上标签（见 agent 手册）。
   * 是 cyclops 部署的、但归同一集群里的另一个 agent 管，也拒绝。
   */
  async function assertNotForeign(
    target: HelmTarget | HelmDeployTarget,
    appId?: string
  ) {
    const find = async (selector: string[]) => {
      const { stdout } = await runOrThrow("helm", [
        ...helmContext,
        "list",
        "-n",
        target.namespace,
        "--all",
        "--filter",
        `^${target.release.replaceAll(".", "\\.")}$`,
        ...selector,
        "-o",
        "json",
      ]);
      return (JSON.parse(stdout) as unknown[]).length > 0;
    };
    if (!(await find([]))) {
      return;
    }
    if (!(await find(["--selector", MANAGED_LABEL]))) {
      throw new ForeignReleaseError(target.release, target.namespace);
    }
    if (
      appId &&
      (await find(["--selector", "cyclops.36node.com/app"])) &&
      !(await find(["--selector", `cyclops.36node.com/app=${appId}`]))
    ) {
      throw new ForeignReleaseError(target.release, target.namespace);
    }
    for (const selector of ownedSelectors(options.agentId)) {
      if (await find(["--selector", selector])) {
        return;
      }
    }
    throw new OtherAgentReleaseError(target.release, target.namespace);
  }

  let namespacedKinds: Promise<Set<string>> | undefined;
  /** 集群里命名空间级资源的 kind。装了新的 CRD 要重启 agent 才看得到 */
  function loadNamespacedKinds(): Promise<Set<string>> {
    namespacedKinds ??= runOrThrow("kubectl", [
      ...kubectlContext,
      "api-resources",
      "--namespaced=true",
      "--no-headers",
    ])
      .then(({ stdout }) => {
        const kinds = new Set<string>();
        for (const line of stdout.split("\n")) {
          const kind = line.trim().split(WHITESPACE).at(-1);
          if (kind) {
            kinds.add(kind);
          }
        }
        return kinds;
      })
      .catch((error: unknown) => {
        namespacedKinds = undefined;
        throw error;
      });
    return namespacedKinds;
  }

  /** 渲染 chart 并检查约束，不通过就抛 ChartPolicyError，集群里什么都不改 */
  async function assertPolicy(
    target: HelmDeployTarget,
    valuesFile: string,
    log: (line: string) => void
  ) {
    if (!target.policy) {
      return;
    }
    log("检查 chart 是否符合部署约束");
    const args = [
      ...helmContext,
      "template",
      target.release,
      target.chart.ref,
      "--version",
      target.chart.version,
      "-n",
      target.namespace,
      "-f",
      valuesFile,
    ];
    if (options.plainHttp) {
      args.push("--plain-http");
    }
    const { stdout } = await namespaceSecrets.withRegistryConfig(
      target.namespace,
      target.chart.ref,
      (registryArgs) => runOrThrow("helm", [...args, ...registryArgs])
    );
    const renderedResources = parseAllDocuments(stdout)
      .map((doc) => doc.toJS() as RenderedResource | null)
      .filter((resource): resource is RenderedResource =>
        Boolean(resource?.kind)
      );
    const violations = checkRendered(
      renderedResources,
      target,
      target.policy,
      await loadNamespacedKinds()
    );
    if (violations.length > 0) {
      const shown = violations.slice(0, MAX_VIOLATIONS);
      if (violations.length > shown.length) {
        shown.push(`另有 ${violations.length - shown.length} 处`);
      }
      throw new ChartPolicyError(shown);
    }
  }

  /** namespace 由 agent 建，不交给 helm：chart 不能借机建别的 namespace */
  async function ensureNamespace(
    namespace: string,
    log: (line: string) => void
  ) {
    const exists = await run("kubectl", [
      ...kubectlContext,
      "get",
      "namespace",
      namespace,
      "-o",
      "jsonpath={.status.phase}",
    ]);
    if (exists.code === 0) {
      // 刚删掉的命名空间（比如 PR 关了又马上重开）还在清理：直接说清楚，不让 helm 报一个看不懂的错
      if (exists.stdout.trim() === "Terminating") {
        throw new Error(`命名空间 ${namespace} 正在删除，等它删完再部署`);
      }
      return;
    }
    log(`创建命名空间 ${namespace}`);
    await runOrThrow("kubectl", [
      ...kubectlContext,
      "create",
      "namespace",
      namespace,
    ]);
    await runOrThrow("kubectl", [
      ...kubectlContext,
      "label",
      "namespace",
      namespace,
      MANAGED_LABEL,
    ]);
  }

  async function installChart(
    target: HelmDeployTarget,
    log: (line: string) => void
  ) {
    const dir = await mkdtemp(join(tmpdir(), "cyclops-helm-"));
    try {
      const valuesFile = join(dir, "values.json");
      if (target.policy) {
        await ensureNamespace(target.namespace, log);
        await namespaceSecrets.syncImagePull(target.namespace, log);
      }
      await writeFile(
        valuesFile,
        JSON.stringify(await secrets.prepare(target, log))
      );
      await assertPolicy(target, valuesFile, log);

      const args = [
        ...helmContext,
        "upgrade",
        "--install",
        target.release,
        target.chart.ref,
        "--version",
        target.chart.version,
        "-n",
        target.namespace,
        ...(target.policy ? [] : ["--create-namespace"]),
        "--labels",
        releaseLabels(options.agentId, target.appId),
        "-f",
        valuesFile,
      ];
      if (options.plainHttp) {
        args.push("--plain-http");
      }
      log(
        `helm upgrade --install ${target.release} ${target.chart.ref}@${target.chart.version} -n ${target.namespace}`
      );
      if (target.appId) {
        await resources.capture(target, target.appId, "deploy");
      }
      try {
        await namespaceSecrets.withRegistryConfig(
          target.namespace,
          target.chart.ref,
          (registryArgs) =>
            runOrThrow("helm", [...args, ...registryArgs], { onLine: log })
        );
      } finally {
        if (target.appId) {
          await resources.capture(target, target.appId);
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  return {
    type: "helm",

    async deploy(target, log) {
      await assertNotForeign(target, target.appId);
      await installChart(target, log);
    },

    async uninstall(target, log, appId) {
      await assertNotForeign(target, appId);
      if (appId) {
        await resources.capture(target, appId);
      }
      log(`helm uninstall ${target.release} -n ${target.namespace}`);
      await runOrThrow(
        "helm",
        [
          ...helmContext,
          "uninstall",
          target.release,
          "-n",
          target.namespace,
          "--ignore-not-found",
          "--wait",
        ],
        { onLine: log }
      );
      await secrets.removeIfCopied(target, log);
    },

    async cleanup(target, appId, neverDeployed, log) {
      await assertNotForeign(target, appId);
      // A draft can have no namespace yet. Secret writes and deployments create it.
      const namespace = await runOrThrow("kubectl", [
        ...kubectlContext,
        "get",
        "namespace",
        target.namespace,
        "--ignore-not-found",
        "-o",
        "name",
      ]);
      if (!namespace.stdout.trim()) {
        return;
      }
      await resources.capture(
        target,
        appId,
        neverDeployed ? "draft-cleanup" : "cleanup"
      );
      await runOrThrow(
        "helm",
        [
          ...helmContext,
          "uninstall",
          target.release,
          "-n",
          target.namespace,
          "--ignore-not-found",
          "--wait",
        ],
        { onLine: log }
      );
      await resources.cleanup(target, appId, log);
      await secrets.cleanup(target, appId, log);
    },

    async setSecrets(target, appId, values, log) {
      await resources.assertActive(target, appId);
      await secrets.set(target, appId, values, log);
    },

    deleteSecrets: (target, appId, names, log) =>
      secrets.delete(target, appId, names, log),

    async list() {
      const releases: { name: string; namespace: string }[] = [];
      for (const selector of ownedSelectors(options.agentId)) {
        const { stdout } = await runOrThrow("helm", [
          ...helmContext,
          "list",
          "--all-namespaces",
          "--selector",
          selector,
          "-o",
          "json",
        ]);
        releases.push(
          ...(JSON.parse(stdout) as { name: string; namespace: string }[])
        );
      }
      return releases.map((release) => ({
        type: "helm" as const,
        release: release.name,
        namespace: release.namespace,
      }));
    },

    async status(target): Promise<Snapshot> {
      const status = await run("helm", [
        ...helmContext,
        "get",
        "metadata",
        target.release,
        "-n",
        target.namespace,
        "-o",
        "json",
      ]);
      if (status.code !== 0) {
        if (status.stderr.includes("not found")) {
          return {
            installed: false,
            workloads: [],
            secretNames: await secrets.names(target),
          };
        }
        throw new Error(`helm get metadata 失败: ${status.stderr.trim()}`);
      }
      const release = z
        .object({ revision: z.number().int(), version: z.string() })
        .parse(JSON.parse(status.stdout));

      const [{ items, pods }, secretNames] = await Promise.all([
        loadWorkloads(target),
        secrets.names(target),
      ]);
      return {
        installed: true,
        revision: release.revision,
        chartVersion: release.version,
        workloads: items.map((item) => toWorkload(item, pods)),
        secretNames,
      };
    },

    async logs(target, logOptions, onLine) {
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
          "kubectl",
          kubectl(target.namespace, [
            "logs",
            logOptions.instance,
            ...logArgs(logOptions),
          ]),
          runOptions
        );
        return;
      }

      // 整个服务（或整个应用）的日志：逐个 Pod 取，行首带上 Pod 名
      const { items, pods } = await loadWorkloads(target);
      const workloads = logOptions.service
        ? items.filter((item) => item.metadata.name === logOptions.service)
        : items;
      if (logOptions.service && workloads.length === 0) {
        throw new NotInTargetError("服务", logOptions.service);
      }
      const names = pods
        .filter((pod) => workloads.some((item) => belongsTo(pod, item)))
        .map((pod) => pod.metadata.name);

      const failed = (name: string, error: unknown) =>
        `[${name}] 读取日志失败: ${error instanceof Error ? error.message : String(error)}`;

      // 持续跟随时来一行发一行，没法排序
      if (logOptions.followSeconds > 0) {
        await Promise.all(
          names.map((name) =>
            runOrThrow(
              "kubectl",
              kubectl(target.namespace, ["logs", name, ...logArgs(logOptions)]),
              { ...runOptions, onLine: (line) => onLine(`[${name}] ${line}`) }
            ).catch((error: unknown) => onLine(failed(name, error)))
          )
        );
        return;
      }

      // 各实例都取最后 tail 行，合在一起按时间排，再留最后 tail 行：
      // 结果是整个服务（应用）最新的 tail 行，不是每个实例各 tail 行
      const errors: string[] = [];
      const sources = await Promise.all(
        names.map(async (name) => {
          const lines: string[] = [];
          await runOrThrow(
            "kubectl",
            kubectl(target.namespace, ["logs", name, ...logArgs(logOptions)]),
            { ...runOptions, onLine: (line) => lines.push(line) }
          ).catch((error: unknown) => {
            errors.push(failed(name, error));
          });
          return { name, lines };
        })
      );
      for (const line of [
        ...mergeByTime(sources, logOptions.tail),
        ...errors,
      ]) {
        onLine(line);
      }
    },

    async describe(target, instance) {
      await assertInstance(target, instance);
      const { stdout } = await runOrThrow(
        "kubectl",
        kubectl(target.namespace, ["describe", "pod", instance])
      );
      return stdout.slice(0, MAX_DESCRIBE_CHARS);
    },

    async chartValues(chart, namespace) {
      const args = [...helmContext, "show", "values", chart.ref];
      // 没指定版本时取最新的，预发布版本也算（helm 默认只看正式版本）
      args.push(
        ...(chart.version ? ["--version", chart.version] : ["--devel"])
      );
      if (options.plainHttp) {
        args.push("--plain-http");
      }
      const { stdout } = await namespaceSecrets.withRegistryConfig(
        namespace,
        chart.ref,
        (registryArgs) => runOrThrow("helm", [...args, ...registryArgs])
      );
      return stdout.slice(0, MAX_DESCRIBE_CHARS);
    },

    async chartVersions(chart, namespace) {
      const location = chartLocation(chart.ref);
      if (!location) {
        throw new Error("chart 地址不合规，读不到版本");
      }
      // 和拉 chart 时一样：这个命名空间配了就用它的，没配用 agent 自己的，都没有就匿名
      const auth = await namespaceSecrets.authFor(namespace, location.host);
      const tags = await listRegistryTags({
        ...location,
        auth,
        plainHttp: options.plainHttp,
      });
      return pickChartVersions(tags);
    },

    syncRegistry: (input, log) => namespaceSecrets.syncRegistry(input, log),
    namespaceSecrets: (scope) => namespaceSecrets.list(scope),
    setSharedSecrets: (scope, values, log) =>
      namespaceSecrets.setShared(scope, values, log),
    deleteSharedSecrets: (scope, names, log) =>
      namespaceSecrets.deleteShared(scope, names, log),
    setRegistryCredential: (scope, credential, log) =>
      namespaceSecrets.setRegistry(scope, credential, log),
    deleteRegistryCredential: (scope, host, log) =>
      namespaceSecrets.deleteRegistry(scope, host, log),

    async deleteNamespace(namespace, log) {
      const found = await run("kubectl", [
        ...kubectlContext,
        "get",
        "namespace",
        namespace,
        "-o",
        "json",
      ]);
      if (found.code !== 0) {
        if (found.stderr.includes("NotFound")) {
          log(`命名空间 ${namespace} 不存在，不用删`);
          return;
        }
        throw new Error(`读取命名空间失败: ${found.stderr.trim()}`);
      }
      const labels =
        (
          JSON.parse(found.stdout) as {
            metadata?: { labels?: Record<string, string> };
          }
        ).metadata?.labels ?? {};
      const [key, value] = MANAGED_LABEL.split("=");
      if (!key || labels[key] !== value) {
        throw new Error(
          `命名空间 ${namespace} 不是 cyclops 建的（没有管理标签），拒绝删除`
        );
      }
      const releases = await runOrThrow("helm", [
        ...helmContext,
        "list",
        "-n",
        namespace,
        "--all",
        "-q",
      ]);
      const left = releases.stdout.split(WHITESPACE).filter(Boolean);
      if (left.length > 0) {
        throw new Error(
          `命名空间 ${namespace} 里还有 release：${left.join("、")}，先卸载再删命名空间`
        );
      }
      log(`删除命名空间 ${namespace}（不等它删完）`);
      await runOrThrow("kubectl", [
        ...kubectlContext,
        "delete",
        "namespace",
        namespace,
        "--wait=false",
      ]);
    },

    async restart(target, service, log) {
      const { workload } = await findWorkload(target, service);
      if (!RESTARTABLE_KINDS.has(workload.kind)) {
        throw new UnsupportedError(`${workload.kind} 不支持重启`);
      }
      await runOrThrow(
        "kubectl",
        kubectl(target.namespace, [
          "rollout",
          "restart",
          `${workload.kind.toLowerCase()}/${service}`,
        ]),
        { onLine: log }
      );
    },

    async scale(target, service, replicas, log) {
      const { workload } = await findWorkload(target, service);
      if (!SCALABLE_KINDS.has(workload.kind)) {
        throw new UnsupportedError(`${workload.kind} 不支持调整副本数`);
      }
      await runOrThrow(
        "kubectl",
        kubectl(target.namespace, [
          "scale",
          `${workload.kind.toLowerCase()}/${service}`,
          `--replicas=${replicas}`,
        ]),
        { onLine: log }
      );
    },

    async suspend(target, service, suspended, log) {
      const { workload } = await findWorkload(target, service);
      if (workload.kind !== "CronJob") {
        throw new UnsupportedError("只有 CronJob 可以暂停 / 恢复");
      }
      await runOrThrow(
        "kubectl",
        kubectl(target.namespace, [
          "patch",
          "cronjob",
          service,
          "--type=merge",
          "-p",
          JSON.stringify({ spec: { suspend: suspended } }),
        ]),
        { onLine: log }
      );
    },
  };
}
