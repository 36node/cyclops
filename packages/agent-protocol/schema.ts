import z from "zod";

/** 协议版本。不兼容的改动要加一，agent 拒绝版本不同的指令。 */
export const PROTOCOL_VERSION = 1;

/** 环境 id、应用 id、profile、helm release、compose project 共用的命名规则 */
export const nameSchema = z
  .string()
  .regex(
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/,
    "只能包含小写字母、数字和 -，且不能以 - 开头或结尾"
  );

/** agent 连接 MQTT 的用户名：每个环境一个账号，broker 按它限制能收发的 topic */
export const AGENT_USER_PREFIX = "agent:";
export const agentUsername = (envId: string) => AGENT_USER_PREFIX + envId;

export const agentTypeSchema = z.enum(["helm", "compose"]);
export type AgentType = z.infer<typeof agentTypeSchema>;

// ─── presence ───────────────────────────────────────────────────────────────

export const presenceSchema = z.object({
  protocol: z.number().int(),
  envId: nameSchema,
  status: z.enum(["online", "offline"]),
  type: agentTypeSchema,
  agentVersion: z.string(),
  at: z.iso.datetime(),
});
export type Presence = z.infer<typeof presenceSchema>;

// ─── 指令 ───────────────────────────────────────────────────────────────────

const helmTargetSchema = z.object({
  type: z.literal("helm"),
  release: nameSchema,
  namespace: nameSchema,
});

const composeTargetSchema = z.object({
  type: z.literal("compose"),
  project: nameSchema,
});

const targetSchema = z.discriminatedUnion("type", [
  helmTargetSchema,
  composeTargetSchema,
]);
export type Target = z.infer<typeof targetSchema>;

const helmDeploySchema = helmTargetSchema.extend({
  chart: z.object({
    /** OCI 引用，如 oci://harbor.36node.com/charts/sample-app */
    ref: z.string().regex(/^oci:\/\/[\w.\-:/]+$/, "chart 必须是 oci:// 引用"),
    version: z.string().min(1),
  }),
  values: z.record(z.string(), z.unknown()).default({}),
});

const composeDeploySchema = composeTargetSchema.extend({
  /** compose 文件内容 */
  compose: z.string().min(1),
  /** 写入 .env，供 compose 文件做变量替换 */
  env: z
    .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string())
    .default({}),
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
  target: z.discriminatedUnion("type", [helmDeploySchema, composeDeploySchema]),
});

export const uninstallCommandSchema = z.object({
  ...commandBase,
  action: z.literal("uninstall"),
  target: targetSchema,
});

export const statusCommandSchema = z.object({
  ...commandBase,
  action: z.literal("status"),
  target: targetSchema,
});

/** 工作负载名（Deployment / StatefulSet / CronJob / compose service）或实例名（Pod / 容器） */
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

/** 调整副本数。0 即停止；compose 只支持 0（stop）和 1（start） */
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

export const commandSchema = z.discriminatedUnion("action", [
  deployCommandSchema,
  uninstallCommandSchema,
  statusCommandSchema,
  logsCommandSchema,
  describeCommandSchema,
  restartCommandSchema,
  scaleCommandSchema,
  suspendCommandSchema,
]);
export const ACTIONS = [
  "deploy",
  "uninstall",
  "status",
  "logs",
  "describe",
  "restart",
  "scale",
  "suspend",
] as const;
export type Action = (typeof ACTIONS)[number];
/** 会改变目标的指令：agent 对它们去重，执行后立刻上报状态 */
export const MUTATING_ACTIONS: readonly Action[] = [
  "deploy",
  "uninstall",
  "restart",
  "scale",
  "suspend",
];
export type LogsCommand = z.infer<typeof logsCommandSchema>;
export type Command = z.infer<typeof commandSchema>;
export type DeployCommand = z.infer<typeof deployCommandSchema>;
export type HelmDeployTarget = z.infer<typeof helmDeploySchema>;
export type ComposeDeployTarget = z.infer<typeof composeDeploySchema>;

// ─── agent → cyclops ───────────────────────────────────────────────────────

export const logEventSchema = z.object({
  requestId: z.string(),
  seq: z.number().int().nonnegative(),
  line: z.string(),
  at: z.iso.datetime(),
});
export type LogEvent = z.infer<typeof logEventSchema>;

/** 工作负载的一个实例：Pod（helm）或容器（compose） */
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

/** 目标里一个工作负载（Deployment / StatefulSet / DaemonSet / CronJob / compose Service）的情况 */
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
  /** 目标是否存在（helm release 已安装 / compose project 有容器） */
  installed: z.boolean(),
  /** helm revision；compose 没有 */
  revision: z.number().int().optional(),
  workloads: z.array(workloadSchema),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

/** 目标在一个环境内的唯一标识，同时用作 state topic 的最后一段（名字里没有 `.` 和 `/`） */
export function targetKey(target: Target): string {
  return target.type === "helm"
    ? `helm.${target.namespace}.${target.release}`
    : `compose.${target.project}`;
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
  /** describe 的输出 */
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
