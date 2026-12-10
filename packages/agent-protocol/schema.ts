import z from "zod";

import {
  namespacePrefixSchema,
  registryHostSchema,
  registryUsernameSchema,
} from "./namespace";
import { sealedSecretSchema, secretNameSchema } from "./secret";

/** 协议版本。不兼容的改动要加一，agent 拒绝版本不同的指令。 */
export const PROTOCOL_VERSION = 1;

/** 集群 id、应用 id、profile、helm release 共用的命名规则 */
export const nameSchema = z
  .string()
  .regex(
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/,
    "只能包含小写字母、数字和 -，且不能以 - 开头或结尾"
  );

/** agent 连接 MQTT 的用户名：每个集群一个账号，broker 按它限制能收发的 topic */
export const AGENT_USER_PREFIX = "agent:";
export const agentUsername = (envId: string) => AGENT_USER_PREFIX + envId;

/** 部署方式。目前只有 helm（ADR-0003）；以后加 kustomize 时在这里多一种 */
export const agentTypeSchema = z.enum(["helm"]);
export type AgentType = z.infer<typeof agentTypeSchema>;

// ─── presence ───────────────────────────────────────────────────────────────

export const presenceSchema = z.object({
  protocol: z.number().int(),
  envId: nameSchema,
  status: z.enum(["online", "offline"]),
  type: agentTypeSchema,
  agentVersion: z.string(),
  /**
   * 集群用来接收 Secret 的公钥（SPKI，base64）。presence 这个 topic 只有这个集群的 agent 能发布，
   * cyclops 以它为准。离线消息里可以没有，cyclops 不会因此清掉已经存下的公钥
   */
  publicKey: z.string().min(1).max(4096).optional(),
  /**
   * agent 支持的能力。协议里加了可选字段时旧 agent 会静默忽略（zod 去掉不认识的键），
   * cyclops 据此判断能不能下发依赖新字段的指令。旧 agent 不带这个字段
   */
  features: z.array(z.string().max(64)).max(50).optional(),
  at: z.iso.datetime(),
});
export type Presence = z.infer<typeof presenceSchema>;

/** 模式的模板（deploy 的 namespaceTemplate、命名空间级指令的 template）和 namespace.delete（ADR-0011） */
export const FEATURE_NAMESPACE_PATTERNS = "namespace-patterns";
/** 本版本 agent 支持的能力 */
export const FEATURE_APP_CLEANUP = "app-cleanup";
export const FEATURE_ACCOUNT_REGISTRY = "account-registry";
export const AGENT_FEATURES: readonly string[] = [
  FEATURE_APP_CLEANUP,
  FEATURE_ACCOUNT_REGISTRY,
];

// ─── 指令 ───────────────────────────────────────────────────────────────────

const helmTargetSchema = z.object({
  type: z.literal("helm"),
  release: nameSchema,
  namespace: nameSchema,
});

export const targetSchema = helmTargetSchema;
export type Target = z.infer<typeof targetSchema>;

const helmDeploySchema = helmTargetSchema.extend({
  appId: nameSchema.optional(),
  chart: z.object({
    /** OCI 引用，如 oci://harbor.36node.com/charts/sample-app */
    ref: z.string().regex(/^oci:\/\/[\w.\-:/]+$/, "chart 必须是 oci:// 引用"),
    version: z.string().min(1),
  }),
  values: z.record(z.string(), z.unknown()).default({}),
  /**
   * 这个版本需要的 Secret（ADR-0003）。指令里只有变量名，没有值：值已经在集群里。
   * agent 发现缺少就拒绝部署；齐了就往 values 里注入 cyclops.secretName 和 cyclops.secretChecksum
   */
  secrets: z
    .object({
      appId: nameSchema,
      names: z.array(secretNameSchema).max(200),
      /** 这个 profile 是从另一个 profile 复制出来的（PR 预览）：缺的变量从来源目标的 Secret 里复制 */
      copyFrom: helmTargetSchema.optional(),
    })
    .optional(),
  /**
   * 部署前检查（ADR-0004）。带上它时 agent 先用 helm template 渲染 chart，不满足就拒绝部署；
   * 并且不让 helm 建 namespace：namespace 由 agent 自己先建好。不带时和以前一样（.cyclops/ 发布的应用）
   */
  /**
   * 命名空间从这个模式派生（ADR-0011，值是模式的前缀）：agent 在部署前把模式的模板写进命名空间——
   * 仓库凭证按模板覆盖同一个仓库地址，共享 Secrets 只补命名空间里没有的键
   */
  namespaceTemplate: namespacePrefixSchema.optional(),
  policy: z
    .object({
      /** 只允许命名空间级的资源，而且不能写别的 namespace */
      namespacedOnly: z.boolean().default(true),
      /** 资源名必须等于 release 名或以 `<release>-` 开头 */
      namePrefix: z.boolean().default(true),
    })
    .optional(),
});

const chartRefSchema = z.object({
  ref: z.string().regex(/^oci:\/\/[\w.\-:/]+$/, "chart 必须是 oci:// 引用"),
  /** 不填取最新版本 */
  version: z.string().min(1).optional(),
});

const commandBase = {
  protocol: z.literal(PROTOCOL_VERSION),
  /** 幂等键：agent 对同一 requestId 只执行一次 */
  requestId: z
    .string()
    .min(8)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
  issuedAt: z.iso.datetime(),
  /** 过期后 agent 不再执行，避免离线期间积压的指令在上线后补跑 */
  expiresAt: z.iso.datetime(),
};

export const deployCommandSchema = z.object({
  ...commandBase,
  action: z.literal("deploy"),
  target: helmDeploySchema,
});

export const uninstallCommandSchema = z.object({
  ...commandBase,
  action: z.literal("uninstall"),
  target: targetSchema,
  appId: nameSchema.optional(),
});

export const cleanupCommandSchema = z.object({
  ...commandBase,
  action: z.literal("app.cleanup"),
  target: targetSchema,
  appId: nameSchema,
  neverDeployed: z.boolean().default(false),
});

export const statusCommandSchema = z.object({
  ...commandBase,
  action: z.literal("status"),
  target: targetSchema,
});

/** 工作负载名（Deployment / StatefulSet / CronJob）或实例名（Pod） */
const resourceNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9]([A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$/, "名称不合法");

/**
 * 读取日志。service 和 instance 二选一：service 取该工作负载下所有实例的日志。
 * followSeconds > 0 时持续回传这么多秒后结束；要继续看由调用方再发一条（带 sinceTime）。
 */
export const logsCommandSchema = z.object({
  ...commandBase,
  action: z.literal("logs"),
  target: targetSchema,
  service: resourceNameSchema.optional(),
  instance: resourceNameSchema.optional(),
  tail: z.number().int().min(1).max(5000).default(200),
  sinceTime: z.iso.datetime().optional(),
  followSeconds: z.number().int().min(0).max(120).default(0),
});

export const describeCommandSchema = z.object({
  ...commandBase,
  action: z.literal("describe"),
  target: targetSchema,
  instance: resourceNameSchema,
});

export const restartCommandSchema = z.object({
  ...commandBase,
  action: z.literal("restart"),
  target: targetSchema,
  service: resourceNameSchema,
});

/** 调整副本数。0 即停止 */
export const scaleCommandSchema = z.object({
  ...commandBase,
  action: z.literal("scale"),
  target: targetSchema,
  service: resourceNameSchema,
  replicas: z.number().int().min(0).max(100),
});

/** 暂停 / 恢复 CronJob */
export const suspendCommandSchema = z.object({
  ...commandBase,
  action: z.literal("suspend"),
  target: targetSchema,
  service: resourceNameSchema,
  suspended: z.boolean(),
});

/**
 * 设置 Secret。items 里是用这个集群的公钥加密的值，agent 解密后写进
 * 目标 namespace 里的 K8s Secret `<release>-cyclops-secrets`。目标不需要已经部署。
 */
export const secretSetCommandSchema = z.object({
  ...commandBase,
  action: z.literal("secret.set"),
  target: targetSchema,
  appId: nameSchema,
  items: z
    .array(z.object({ name: secretNameSchema, sealed: sealedSecretSchema }))
    .min(1)
    .max(100),
});

/** 删除 Secret 里的变量；all 为 true 时删掉整个 Secret */
export const secretDeleteCommandSchema = z.object({
  ...commandBase,
  action: z.literal("secret.delete"),
  target: targetSchema,
  appId: nameSchema,
  names: z.array(secretNameSchema).max(200).default([]),
  all: z.boolean().default(false),
});

/**
 * 读 chart 自带的默认 values（helm show values），给界面对照着写覆盖值。
 * target 只用来确定凭证和权限的范围，不要求已经部署
 */
export const chartValuesCommandSchema = z.object({
  ...commandBase,
  action: z.literal("chart.values"),
  target: targetSchema,
  chart: chartRefSchema,
});

/**
 * chart 在仓库里有哪些版本，由 agent 直接问仓库（用这个命名空间的凭证）。
 * 结果的 output 是版本号数组（chartVersionsSchema），新的在前。chart.version 不用。
 */
export const chartVersionsCommandSchema = z.object({
  ...commandBase,
  action: z.literal("chart.versions"),
  target: targetSchema,
  chart: chartRefSchema,
});

/**
 * 命名空间级的 Secret（ADR-0004）。这几条指令的 target 只用到 namespace，
 * release 是占位值（namespaceTarget）。结果的 output 是这个命名空间现有的名字（NamespaceSecrets）。
 * 带 template（模式的前缀，ADR-0011）时操作的是这个模式的模板，target 是 templateTarget()。
 */
const templateField = { template: namespacePrefixSchema.optional() };

export const namespaceSecretsCommandSchema = z.object({
  ...commandBase,
  action: z.literal("namespace.secrets"),
  target: targetSchema,
  ...templateField,
});

/** 设置共享 Secrets：解密后写进目标 namespace 的 K8s Secret `shared-secrets` */
export const sharedSetCommandSchema = z.object({
  ...commandBase,
  action: z.literal("shared.set"),
  target: targetSchema,
  ...templateField,
  items: z
    .array(z.object({ name: secretNameSchema, sealed: sealedSecretSchema }))
    .min(1)
    .max(100),
});

export const sharedDeleteCommandSchema = z.object({
  ...commandBase,
  action: z.literal("shared.delete"),
  target: targetSchema,
  ...templateField,
  names: z.array(secretNameSchema).min(1).max(200),
});

/** 设置一个仓库的凭证。sealed 里是密码；用户名不是秘密，明文传 */
export const registrySetCommandSchema = z.object({
  ...commandBase,
  action: z.literal("registry.set"),
  target: targetSchema,
  ...templateField,
  host: registryHostSchema,
  username: registryUsernameSchema,
  sealed: sealedSecretSchema,
});

export const registryDeleteCommandSchema = z.object({
  ...commandBase,
  action: z.literal("registry.delete"),
  target: targetSchema,
  ...templateField,
  host: registryHostSchema,
});

/**
 * 删除整个命名空间（ADR-0011）：只用于从模式派生的命名空间。agent 再核一遍：
 * 带 cyclops 的管理标签、不受保护、里面没有 helm release，才删（不等它删完）
 */
export const namespaceDeleteCommandSchema = z.object({
  ...commandBase,
  action: z.literal("namespace.delete"),
  target: targetSchema,
});

export const registrySyncCommandSchema = z.object({
  ...commandBase,
  action: z.literal("registry.sync"),
  target: targetSchema,
  owner: z.string().min(1).max(255),
  version: z.number().int().nonnegative(),
  sealed: sealedSecretSchema,
});

export const commandSchema = z.discriminatedUnion("action", [
  deployCommandSchema,
  uninstallCommandSchema,
  cleanupCommandSchema,
  registrySyncCommandSchema,
  statusCommandSchema,
  logsCommandSchema,
  describeCommandSchema,
  restartCommandSchema,
  scaleCommandSchema,
  suspendCommandSchema,
  secretSetCommandSchema,
  secretDeleteCommandSchema,
  chartValuesCommandSchema,
  chartVersionsCommandSchema,
  namespaceSecretsCommandSchema,
  sharedSetCommandSchema,
  sharedDeleteCommandSchema,
  registrySetCommandSchema,
  registryDeleteCommandSchema,
  namespaceDeleteCommandSchema,
]);
export const ACTIONS = [
  "deploy",
  "uninstall",
  "app.cleanup",
  "status",
  "logs",
  "describe",
  "restart",
  "scale",
  "suspend",
  "secret.set",
  "secret.delete",
  "chart.values",
  "chart.versions",
  "namespace.secrets",
  "shared.set",
  "shared.delete",
  "registry.set",
  "registry.sync",
  "registry.delete",
  "namespace.delete",
] as const;
export type Action = (typeof ACTIONS)[number];
/** 会改变目标的指令：agent 对它们去重，执行后立刻上报状态 */
export const MUTATING_ACTIONS: readonly Action[] = [
  "deploy",
  "uninstall",
  "app.cleanup",
  "restart",
  "scale",
  "suspend",
  "secret.set",
  "secret.delete",
  "shared.set",
  "shared.delete",
  "registry.set",
  "registry.sync",
  "registry.delete",
  "namespace.delete",
];
/** 不针对某个应用的指令：执行后不查目标状态，结果在 output 里 */
export const TARGETLESS_ACTIONS: readonly Action[] = [
  "app.cleanup",
  "logs",
  "describe",
  "chart.values",
  "chart.versions",
  "namespace.secrets",
  "shared.set",
  "shared.delete",
  "registry.set",
  "registry.sync",
  "registry.delete",
  "namespace.delete",
];
export type LogsCommand = z.infer<typeof logsCommandSchema>;
export type Command = z.infer<typeof commandSchema>;
export type DeployCommand = z.infer<typeof deployCommandSchema>;
export type HelmDeployTarget = z.infer<typeof helmDeploySchema>;

// ─── agent → cyclops ───────────────────────────────────────────────────────

export const logEventSchema = z.object({
  requestId: z.string(),
  seq: z.number().int().nonnegative(),
  line: z.string(),
  at: z.iso.datetime(),
});
export type LogEvent = z.infer<typeof logEventSchema>;

/** 工作负载的一个实例（Pod） */
export const instanceSchema = z.object({
  name: z.string(),
  /** Running / Pending / CrashLoopBackOff / exited …… 给人看的状态 */
  status: z.string(),
  ready: z.boolean(),
  restarts: z.number().int().default(0),
  image: z.string().optional(),
  startedAt: z.string().optional(),
});
export type Instance = z.infer<typeof instanceSchema>;

/** 目标里一个工作负载（Deployment / StatefulSet / DaemonSet / CronJob）的情况 */
export const workloadSchema = z.object({
  name: z.string(),
  kind: z.string(),
  ready: z.number().int(),
  desired: z.number().int(),
  instances: z.array(instanceSchema).default([]),
  /** CronJob 专有 */
  schedule: z.string().optional(),
  suspended: z.boolean().optional(),
});
export type Workload = z.infer<typeof workloadSchema>;

export const snapshotSchema = z.object({
  /** 目标是否存在（helm release 已安装） */
  installed: z.boolean(),
  /** helm revision */
  revision: z.number().int().optional(),
  /** 集群实际安装的 chart 版本（外部管理应用没有本地部署历史） */
  chartVersion: z.string().optional(),
  workloads: z.array(workloadSchema),
  /**
   * 目标的 Secret 里现有的变量名（不含值）。目标没部署时也会有：Secret 可以先于部署设置，
   * 卸载后默认保留。有人在集群里直接改了也能从这里看出来
   */
  secretNames: z.array(z.string()).optional(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

/** 目标在一个集群内的唯一标识，同时用作 state topic 的最后一段（名字里没有 `.` 和 `/`） */
export function targetKey(target: Target): string {
  return `helm.${target.namespace}.${target.release}`;
}

/** agent 主动上报的目标状态。不需要 cyclops 请求，变化时和定期都会发 */
export const stateEventSchema = z.object({
  protocol: z.number().int(),
  envId: nameSchema,
  target: targetSchema,
  snapshot: snapshotSchema,
  at: z.iso.datetime(),
});
export type StateEvent = z.infer<typeof stateEventSchema>;

export const resultSchema = z.object({
  protocol: z.number().int(),
  requestId: z.string(),
  action: z.enum(ACTIONS),
  status: z.enum(["succeeded", "failed"]),
  /** describe、chart.values 的输出；命名空间级 Secret 的指令放 NamespaceSecrets 的 JSON */
  output: z.string().optional(),
  /** failed 时的原因；rejected 表示指令没有被执行（过期、不支持、校验失败） */
  error: z.string().optional(),
  rejected: z.boolean().optional(),
  snapshot: snapshotSchema.optional(),
  finishedAt: z.iso.datetime(),
});
export type Result = z.infer<typeof resultSchema>;

export function isReady(snapshot: Snapshot): boolean {
  return (
    snapshot.installed &&
    snapshot.workloads.length > 0 &&
    snapshot.workloads.every(
      (w) => w.kind === "CronJob" || w.ready >= w.desired
    )
  );
}
