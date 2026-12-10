import type {
  AgentType,
  HelmDeployTarget,
  NamespaceSecrets,
  RegistrySnapshot,
  Snapshot,
  Target,
} from "@repo/agent-protocol";

export type LogFn = (line: string) => void;

/** 命名空间级 Secret 的作用范围：一个命名空间，或者一个模式的模板（值是模式的前缀，ADR-0011） */
export type SecretScope = { namespace: string } | { template: string };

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
 * 一种部署方式的执行器。目前只有 helm；指令的 target.type 与执行器 type 不一致时由 agent 拒绝。
 *
 * 所有按名字操作的方法（logs、describe、restart、scale、suspend）都必须先确认
 * 这个服务 / 实例属于该目标，不能借目标的名义操作集群里的其他资源。
 */
export type Executor = {
  type: AgentType;
  /** 版本声明了 Secret 时，缺少任何一个都要拒绝（MissingSecretsError） */
  deploy(target: HelmDeployTarget, log: LogFn): Promise<void>;
  /** 卸载默认保留 Secret；从别的 profile 复制来的（PR 预览）一起删掉 */
  uninstall(target: Target, log: LogFn, appId?: string): Promise<void>;
  cleanup?(
    target: Target,
    appId: string,
    neverDeployed: boolean,
    log: LogFn
  ): Promise<void>;
  /**
   * 把这些值写进目标的 Secret（合并，不动其他变量）。目标不需要已经部署。
   * values 是明文：不能写进日志、错误信息和命令行参数
   */
  setSecrets(
    target: Target,
    appId: string,
    values: Record<string, string>,
    log: LogFn
  ): Promise<void>;
  /** 删除 Secret 里的变量；names 为 "all" 时删掉整个 Secret */
  deleteSecrets(
    target: Target,
    appId: string,
    names: string[] | "all",
    log: LogFn
  ): Promise<void>;
  status(target: Target): Promise<Snapshot>;
  /** 本集群里由 cyclops 部署的所有目标，用于主动上报状态 */
  list(): Promise<Target[]>;
  logs(target: Target, options: LogsOptions, onLine: LogFn): Promise<void>;
  describe(target: Target, instance: string): Promise<string>;
  /** chart 自带的默认 values（YAML 原文）。namespace 用来找这个仓库的凭证 */
  chartValues(
    chart: { ref: string; version?: string },
    namespace: string
  ): Promise<string>;
  /** chart 在仓库里的版本号，新的在前。namespace 用来找这个仓库的凭证 */
  chartVersions(chart: { ref: string }, namespace: string): Promise<string[]>;
  /** 命名空间级的 Secret（ADR-0004）：现有的共享 Secret 名和仓库凭证，不含值 */
  namespaceSecrets(scope: SecretScope): Promise<NamespaceSecrets>;
  /** 写进 namespace（或模板）的 `shared-secrets`（合并）。values 是明文 */
  setSharedSecrets(
    scope: SecretScope,
    values: Record<string, string>,
    log: LogFn
  ): Promise<void>;
  deleteSharedSecrets(
    scope: SecretScope,
    names: string[],
    log: LogFn
  ): Promise<void>;
  /** 设置一个仓库的凭证，之后这个 namespace 里拉这个仓库的 chart 都用它。password 是明文 */
  setRegistryCredential(
    scope: SecretScope,
    credential: { host: string; username: string; password: string },
    log: LogFn
  ): Promise<void>;
  deleteRegistryCredential(
    scope: SecretScope,
    host: string,
    log: LogFn
  ): Promise<void>;
  /**
   * 删除整个命名空间（ADR-0011，从模式派生的命名空间用完清理）。只删带 cyclops 管理标签、
   * 里面没有 helm release 的；不存在算成功；不等它删完
   */
  syncRegistry?(
    input: {
      namespace: string;
      owner: string;
      version: number;
      entries: RegistrySnapshot;
    },
    log: LogFn
  ): Promise<void>;
  deleteNamespace(namespace: string, log: LogFn): Promise<void>;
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

export class OtherAgentReleaseError extends Error {
  constructor(release: string, namespace: string) {
    super(
      `release ${release}（namespace ${namespace}）由集群里的另一个 agent 管理，拒绝操作`
    );
    this.name = "OtherAgentReleaseError";
  }
}

export class ForeignSecretError extends Error {
  /** owner：这个 Secret 是集群里另一个 agent 写的，它的身份 */
  constructor(name: string, namespace: string, owner?: string) {
    super(
      owner
        ? `Secret ${name}（namespace ${namespace}）是集群里另一个 cyclops agent（${owner}）管理的，拒绝使用`
        : `Secret ${name}（namespace ${namespace}）已经存在，但不是 cyclops 为这个应用创建的，拒绝使用`
    );
    this.name = "ForeignSecretError";
  }
}

export class MissingSecretsError extends Error {
  constructor(names: string[]) {
    super(
      `缺少 Secret：${names.join("、")}。先在 cyclops 里为这个集群设置，再部署`
    );
    this.name = "MissingSecretsError";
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

export class ChartPolicyError extends Error {
  constructor(violations: string[]) {
    super(`chart 不符合部署约束，没有部署：${violations.join("；")}`);
    this.name = "ChartPolicyError";
  }
}
