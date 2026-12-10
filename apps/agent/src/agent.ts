import {
  ACTIONS,
  type Action,
  type AgentType,
  type Command,
  commandSchema,
  createTopics,
  type LogEvent,
  MUTATING_ACTIONS,
  PROTOCOL_VERSION,
  patternName,
  type RegistrySnapshot,
  type Result,
  registryCredentialContext,
  registrySnapshotSchema,
  registrySyncContext,
  type SealedSecret,
  type SecretContext,
  sharedSecretContext,
  TARGETLESS_ACTIONS,
  TEMPLATE_TARGET_NAMESPACE,
  type Topics,
} from "@repo/agent-protocol";

import type { Executor, SecretScope } from "./executors/types";
import type { ResultStore } from "./store";

/** 最终结果保留的时间：cyclops 处理后会清除，这里兜底避免 retained 消息无限堆积 */
const RESULT_RETAIN_SECONDS = 7 * 24 * 3600;
const REPLY_RETAIN_SECONDS = 120;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export type PublishFn = (
  topic: string,
  payload: string,
  options?: { retain?: boolean; expirySeconds?: number }
) => Promise<void>;

export type CommandHandlerDeps = {
  envId: string;
  /** topic 前缀以控制端为准（ADR-0008），默认 cyclops */
  topics?: Topics;
  executor: Executor;
  store: ResultStore;
  publish: PublishFn;
  /** 不允许操作的 namespace（helm 模式）：系统 namespace 和 agent 自己所在的 */
  protectedNamespaces?: string[];
  /** 用本集群的私钥解开 Secret 的密文；没有密钥对时不提供，secret.set 会被拒绝 */
  openSecret?: (
    context: SecretContext,
    sealed: SealedSecret
  ) => Promise<string>;
  /** 改变目标的指令结束后调用，用来立刻上报一次状态 */
  onChanged?: () => void;
  now?: () => Date;
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 处理 cyclops 下发的指令：校验 → 去重 → 检查过期和类型 → 执行 → 回传结果。
 * 同一个目标上的指令串行执行，不同目标之间并行。
 */
export function createCommandHandler(deps: CommandHandlerDeps) {
  const now = deps.now ?? (() => new Date());
  const topics = deps.topics ?? createTopics();
  const agentType: AgentType = deps.executor.type;
  const queues = new Map<string, Promise<void>>();

  const isMutating = (action: Action) => MUTATING_ACTIONS.includes(action);

  async function publishResult(result: Result) {
    await deps.publish(
      topics.result(deps.envId, result.requestId),
      JSON.stringify(result),
      {
        retain: true,
        // 部署 / 卸载的结果要等 cyclops 确认（它可能正在重启）；其余是即时请求
        expirySeconds:
          result.action === "deploy" ||
          result.action === "uninstall" ||
          result.action === "app.cleanup"
            ? RESULT_RETAIN_SECONDS
            : REPLY_RETAIN_SECONDS,
      }
    );
  }

  async function finish(
    command: Pick<Command, "requestId" | "action">,
    outcome: Pick<
      Result,
      "status" | "error" | "rejected" | "snapshot" | "output"
    >
  ) {
    const result: Result = {
      protocol: PROTOCOL_VERSION,
      requestId: command.requestId,
      action: command.action,
      finishedAt: now().toISOString(),
      ...outcome,
    };
    // 只读指令不改变目标，不需要去重
    if (isMutating(command.action)) {
      await deps.store.save(result);
    }
    await publishResult(result);
  }

  /** 这条指令的输出通道。cyclops 按 (requestId, seq) 去重，seq 必须逐行递增 */
  function createLog(requestId: string) {
    let seq = 0;
    return (line: string) => {
      const event: LogEvent = {
        requestId,
        seq,
        line,
        at: now().toISOString(),
      };
      seq += 1;
      deps
        .publish(topics.log(deps.envId, requestId), JSON.stringify(event))
        .catch((error: unknown) => {
          console.error("[agent] publish log failed", describeError(error));
        });
    };
  }

  /** 解密后写进目标的 Secret。明文只在这个函数和执行器里出现，不进日志 */
  async function setSecrets(
    command: Extract<Command, { action: "secret.set" }>,
    log: (line: string) => void
  ) {
    if (!deps.openSecret) {
      throw new Error("这个集群的 agent 没有密钥对，不能接收 Secret");
    }
    const values: Record<string, string> = {};
    for (const item of command.items) {
      values[item.name] = await deps.openSecret(
        {
          envId: deps.envId,
          appId: command.appId,
          namespace: command.target.namespace,
          release: command.target.release,
          name: item.name,
        },
        item.sealed
      );
    }
    await deps.executor.setSecrets(command.target, command.appId, values, log);
  }

  /** 命名空间级的 Secret：解密后写进 namespace（或模式的模板），返回现有的名字 */
  async function performNamespaceSecret(
    command: Extract<
      Command,
      {
        action:
          | "namespace.secrets"
          | "shared.set"
          | "shared.delete"
          | "registry.set"
          | "registry.delete";
      }
    >,
    log: (line: string) => void
  ): Promise<string> {
    const { executor } = deps;
    // 模板：加密上下文里的 namespace 是「前缀*」，给模板的密文挪不到具体的命名空间，反过来也不行
    const scope: SecretScope = command.template
      ? { template: command.template }
      : { namespace: command.target.namespace };
    const contextNamespace = command.template
      ? patternName(command.template)
      : command.target.namespace;
    const open = (
      name: string,
      context: SecretContext,
      sealed: SealedSecret
    ) => {
      if (!deps.openSecret) {
        throw new Error("这个集群的 agent 没有密钥对，不能接收 Secret");
      }
      return deps.openSecret({ ...context, name }, sealed);
    };
    if (command.action === "shared.set") {
      const values: Record<string, string> = {};
      for (const item of command.items) {
        values[item.name] = await open(
          item.name,
          sharedSecretContext(deps.envId, contextNamespace, item.name),
          item.sealed
        );
      }
      await executor.setSharedSecrets(scope, values, log);
    } else if (command.action === "shared.delete") {
      await executor.deleteSharedSecrets(scope, command.names, log);
    } else if (command.action === "registry.set") {
      const password = await open(
        command.host,
        registryCredentialContext(deps.envId, contextNamespace, command.host),
        command.sealed
      );
      await executor.setRegistryCredential(
        scope,
        { host: command.host, username: command.username, password },
        log
      );
    } else if (command.action === "registry.delete") {
      await executor.deleteRegistryCredential(scope, command.host, log);
    }
    return JSON.stringify(await executor.namespaceSecrets(scope));
  }

  /** 执行指令本身，返回要放进结果里的输出（describe、chart.values、命名空间级 Secret 的指令有） */
  async function perform(
    command: Command,
    log: (line: string) => void
  ): Promise<string | undefined> {
    const { executor } = deps;
    switch (command.action) {
      case "deploy":
        await executor.deploy(command.target, log);
        return;
      case "uninstall":
        await executor.uninstall(command.target, log, command.appId);
        return;
      case "app.cleanup":
        if (!executor.cleanup) {
          throw new Error("agent 不支持应用完整删除");
        }
        await executor.cleanup(
          command.target,
          command.appId,
          command.neverDeployed,
          log
        );
        return;
      case "logs":
        await executor.logs(
          command.target,
          {
            service: command.service,
            instance: command.instance,
            tail: command.tail,
            sinceTime: command.sinceTime,
            followSeconds: command.followSeconds,
          },
          log
        );
        return;
      case "describe":
        return await executor.describe(command.target, command.instance);
      case "restart":
        await executor.restart(command.target, command.service, log);
        return;
      case "scale":
        await executor.scale(
          command.target,
          command.service,
          command.replicas,
          log
        );
        return;
      case "suspend":
        await executor.suspend(
          command.target,
          command.service,
          command.suspended,
          log
        );
        return;
      case "secret.set":
        await setSecrets(command, log);
        return;
      case "secret.delete":
        await executor.deleteSecrets(
          command.target,
          command.appId,
          command.all ? "all" : command.names,
          log
        );
        return;
      case "chart.values":
        return await executor.chartValues(
          command.chart,
          command.target.namespace
        );
      case "chart.versions":
        return JSON.stringify(
          await executor.chartVersions(command.chart, command.target.namespace)
        );
      case "registry.sync": {
        if (!(deps.openSecret && executor.syncRegistry)) {
          throw new Error("agent 不支持账号凭证同步");
        }
        const value = await deps.openSecret(
          registrySyncContext(
            deps.envId,
            command.target.namespace,
            command.owner,
            command.version
          ),
          command.sealed
        );
        let entries: RegistrySnapshot;
        try {
          entries = registrySnapshotSchema.parse(JSON.parse(value));
        } catch {
          throw new Error("仓库凭证快照格式无效");
        }
        await executor.syncRegistry(
          {
            namespace: command.target.namespace,
            owner: command.owner,
            version: command.version,
            entries,
          },
          log
        );
        return;
      }
      case "namespace.secrets":
      case "shared.set":
      case "shared.delete":
      case "registry.set":
      case "registry.delete":
        return await performNamespaceSecret(command, log);
      case "namespace.delete":
        await executor.deleteNamespace(command.target.namespace, log);
        return;
      default:
        return;
    }
  }

  async function execute(command: Command, log: (line: string) => void) {
    try {
      const output = await perform(command, log);
      // 日志和 describe 不需要再查一遍状态
      const snapshot = TARGETLESS_ACTIONS.includes(command.action)
        ? undefined
        : await deps.executor.status(command.target);
      await finish(command, { status: "succeeded", snapshot, output });
      if (isMutating(command.action)) {
        deps.onChanged?.();
      }
    } catch (error) {
      const message = describeError(error);
      log(`Error: ${message}`);
      await finish(command, { status: "failed", error: message });
    }
  }

  /** 解析并校验指令；不合法时尽量回一个 rejected 结果，让 cyclops 不用等到超时 */
  async function parse(payload: string): Promise<Command | undefined> {
    let raw: unknown;
    try {
      raw = JSON.parse(payload);
    } catch {
      console.error("[agent] 丢弃无法解析的指令");
      return;
    }

    const parsed = commandSchema.safeParse(raw);
    if (parsed.success) {
      return parsed.data;
    }

    console.error("[agent] 指令校验失败", parsed.error.message);
    const { requestId, action } = (raw ?? {}) as Record<string, unknown>;
    if (
      typeof requestId === "string" &&
      REQUEST_ID_PATTERN.test(requestId) &&
      ACTIONS.includes(action as Action)
    ) {
      await finish(
        { requestId, action: action as Action },
        {
          status: "failed",
          rejected: true,
          error: `指令校验失败: ${parsed.error.issues[0]?.message ?? "invalid"}`,
        }
      );
    }
  }

  /** 不应执行的原因；可以执行时返回 undefined */
  function rejectReason(command: Command): string | undefined {
    if (
      [
        "namespace.delete",
        "shared.set",
        "shared.delete",
        "registry.set",
        "registry.delete",
      ].includes(command.action) ||
      ("template" in command && command.template) ||
      ("namespaceTemplate" in command.target &&
        command.target.namespaceTemplate)
    ) {
      return "命名空间模式、共享 Secrets 和命名空间凭证写入已取消，请升级控制端并完成迁移";
    }
    if (now().getTime() > new Date(command.expiresAt).getTime()) {
      return "指令已过期，未执行";
    }
    if (command.target.type !== agentType) {
      return `本集群的 agent 类型是 ${agentType}，不能执行 ${command.target.type} 目标`;
    }
    if (
      command.target.type === "helm" &&
      command.action !== "status" &&
      deps.protectedNamespaces?.includes(command.target.namespace)
    ) {
      return `namespace ${command.target.namespace} 受保护，不允许通过 cyclops 操作`;
    }
    if (
      "template" in command &&
      command.template &&
      command.target.namespace !== TEMPLATE_TARGET_NAMESPACE
    ) {
      return "模板指令的 target 必须是模板的占位命名空间";
    }
  }

  return async function handle(payload: string): Promise<void> {
    const command = await parse(payload);
    if (!command) {
      return;
    }

    const previous = deps.store.get(command.requestId);
    if (previous) {
      console.log(`[agent] 重复指令 ${command.requestId}，重发已有结果`);
      await publishResult(previous);
      return;
    }

    const reason = rejectReason(command);
    if (reason) {
      await finish(command, {
        status: "failed",
        rejected: true,
        error: reason,
      });
      return;
    }

    const log = createLog(command.requestId);

    // 只读指令不排队：不能让看日志、查状态被同一目标上的部署或卸载挡住
    if (!isMutating(command.action)) {
      await execute(command, log);
      return;
    }

    // 先回一行，cyclops 据此知道指令已送达（没有这一行就是没送到）
    log(`agent 已接收：${command.action}`);

    // Registry snapshots and application mutations share one namespace queue.
    const key = command.target.namespace;
    const run = (queues.get(key) ?? Promise.resolve()).then(async () => {
      const queuedReason = rejectReason(command);
      if (queuedReason) {
        await finish(command, {
          status: "failed",
          rejected: true,
          error: queuedReason,
        });
        return;
      }
      const saved = deps.store.get(command.requestId);
      if (saved) {
        await publishResult(saved);
        return;
      }
      await execute(command, log);
    });
    const settled = run.catch((error: unknown) => {
      console.error("[agent] 执行指令失败", describeError(error));
    });
    queues.set(key, settled);
    await settled;
    if (queues.get(key) === settled) {
      queues.delete(key);
    }
  };
}
