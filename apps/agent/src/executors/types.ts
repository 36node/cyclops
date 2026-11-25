import type {
  AgentType,
  ComposeDeployTarget,
  HelmDeployTarget,
  Snapshot,
  Target,
} from "@repo/agent-protocol";

export type LogFn = (line: string) => void;

export type LogsOptions = {
  /** 工作负载名；和 instance 都不填时取整个目标的日志 */
  service?: string;
  /** 实例名（Pod / 容器） */
  instance?: string;
  tail: number;
  sinceTime?: string;
  /** 大于 0 时持续跟随这么多秒 */
  followSeconds: number;
};

/**
 * 一种部署方式的执行器。agent 按模式只装配一个，
 * 指令的 target.type 与执行器 type 不一致时由 agent 拒绝。
 *
 * 所有按名字操作的方法（logs、describe、restart、scale、suspend）都必须先确认
 * 这个服务 / 实例属于该目标，不能借目标的名义操作环境里的其他资源。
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
  logs(target: Target, options: LogsOptions, onLine: LogFn): Promise<void>;
  describe(target: Target, instance: string): Promise<string>;
  restart(target: Target, service: string, log: LogFn): Promise<void>;
  scale(
    target: Target,
    service: string,
    replicas: number,
    log: LogFn
  ): Promise<void>;
  suspend(
    target: Target,
    service: string,
    suspended: boolean,
    log: LogFn
  ): Promise<void>;
};

export class ForeignReleaseError extends Error {
  constructor(release: string, namespace: string) {
    super(
      `release ${release}（namespace ${namespace}）已经存在，但不是 cyclops 部署的，拒绝接管`
    );
    this.name = "ForeignReleaseError";
  }
}

export class NotInTargetError extends Error {
  constructor(kind: string, name: string) {
    super(`${kind} ${name} 不属于这个应用`);
    this.name = "NotInTargetError";
  }
}

export class UnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedError";
  }
}
