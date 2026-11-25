import type { DeploymentSummary, Snapshot } from "@repo/services/deploy";

export type TargetRow = DeploymentSummary & {
  /** 向 agent 实时查询到的工作负载；环境离线或查询失败时为 null */
  live: Snapshot | null;
};
