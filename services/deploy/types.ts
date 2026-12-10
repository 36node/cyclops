import type { AgentType, Snapshot, Target } from "@repo/agent-protocol";

export type DeployTypeValue = AgentType;

export type EnvironmentSummary = {
  id: string;
  name: string;
  type: DeployTypeValue;
  online: boolean;
  agentVersion: string | null;
  /** 凭证被吊销：agent 不能连接，也不能向它部署 */
  revoked: boolean;
  credentialIssuedAt: string | null;
  lastSeenAt: string | null;
  /** agent 上报的公钥的指纹；agent 还没上报过时为 null，这时不能录入 Secret */
  publicKeyFingerprint: string | null;
};

export type ReleaseSummary = {
  id: string;
  appId: string;
  name: string;
  version: string;
  type: DeployTypeValue;
  profiles: string[];
  createdAt: string;
};

export type DeploymentStatusValue =
  | "pending"
  | "succeeded"
  | "failed"
  | "timeout";

export type DeploymentSummary = {
  id: string;
  appId: string;
  version: string;
  environmentId: string;
  profile: string;
  action: "deploy" | "uninstall";
  status: DeploymentStatusValue;
  target: Target;
  error: string | null;
  snapshot: Snapshot | null;
  operator: string | null;
  createdAt: string;
  finishedAt: string | null;
};

/** 「应用 × 集群 × profile」的最近一次操作，加上 agent 上报的当前状态 */
export type DeploymentTarget = DeploymentSummary & {
  online: boolean;
  /** agent 最近上报的工作负载快照；集群离线、还没上报或上报已过期时为 null */
  live: Snapshot | null;
  liveAt: string | null;
};

export type DeploymentDetail = DeploymentSummary & { logs: string[] };

export type CreateDeploymentInput = {
  appId: string;
  /** 不填用最新版本 */
  version?: string;
  environmentId: string;
  profile: string;
  action?: "deploy" | "uninstall";
  operator?: string;
};

export type VariableValue = string | number | boolean;

export type TargetVariable = {
  /** values 路径 */
  name: string;
  label: string;
  default: VariableValue;
  overridable: boolean;
  /** 当前的覆盖值；没有覆盖时为 null */
  value: VariableValue | null;
};

export type TargetSecretEntry = {
  name: string;
  /** 最新版本的 cyclops.yaml 里声明了这个变量 */
  declared: boolean;
  /** 集群里是否有值。集群离线、问不到时为 null */
  set: boolean | null;
  updatedAt: string | null;
  updatedBy: string | null;
};

/** 一个目标的 Secret 情况，以及给它加密需要的信息。不含任何值 */
export type TargetSecrets = {
  environmentId: string;
  online: boolean;
  /** 加密用的集群公钥（SPKI，base64）和指纹；agent 没上报过时为 null */
  publicKey: string | null;
  publicKeyFingerprint: string | null;
  /** 值会写进这个 namespace 里的 K8s Secret `<release>-cyclops-secrets` */
  target: Target;
  entries: TargetSecretEntry[];
};

export type TargetRef = {
  appId: string;
  environmentId: string;
  profile: string;
};

export type ServiceActionInput = TargetRef &
  (
    | { action: "restart"; service: string }
    | { action: "scale"; service: string; replicas: number }
    | { action: "suspend"; service: string; suspended: boolean }
  );

export type LogsInput = TargetRef & {
  service?: string;
  instance?: string;
  tail?: number;
  sinceTime?: string;
  followSeconds?: number;
};
