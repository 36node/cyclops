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

/** 「应用 × 环境 × profile」的最近一次操作，加上 agent 上报的当前状态 */
export type DeploymentTarget = DeploymentSummary & {
  /** agent 最近上报的工作负载快照；环境离线、还没上报或上报已过期时为 null */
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
  /** helm：values 路径；compose：环境变量名 */
  name: string;
  label: string;
  default: VariableValue;
  overridable: boolean;
  /** 当前的覆盖值；没有覆盖时为 null */
  value: VariableValue | null;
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
