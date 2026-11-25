import type {
  AgentType,
  ComposeDeployTarget,
  HelmDeployTarget,
  Snapshot,
  Target,
} from "@repo/agent-protocol";

export type LogFn = (line: string) => void;

/**
 * 一种部署方式的执行器。agent 按模式只装配一个，
 * 指令的 target.type 与执行器 type 不一致时由 agent 拒绝。
 */
export type Executor = {
  type: AgentType;
  deploy(
    target: HelmDeployTarget | ComposeDeployTarget,
    log: LogFn
  ): Promise<void>;
  uninstall(target: Target, log: LogFn): Promise<void>;
  status(target: Target): Promise<Snapshot>;
  /** 本环境里由 cyclops 部署的所有目标，用于主动上报状态 */
  list(): Promise<Target[]>;
};
