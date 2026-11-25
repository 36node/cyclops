import {
  type AgentType,
  type Command,
  commandSchema,
  type LogEvent,
  PROTOCOL_VERSION,
  type Result,
  topics,
} from "@repo/agent-protocol";

import type { Executor } from "./executors/types";
import type { ResultStore } from "./store";

/** 最终结果保留的时间：cyclops 处理后会清除，这里兜底避免 retained 消息无限堆积 */
const RESULT_RETAIN_SECONDS = 7 * 24 * 3600;
const STATUS_RETAIN_SECONDS = 120;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export type PublishFn = (
  topic: string,
  payload: string,
  options?: { retain?: boolean; expirySeconds?: number }
) => Promise<void>;

export type CommandHandlerDeps = {
  envId: string;
  executor: Executor;
  store: ResultStore;
  publish: PublishFn;
  now?: () => Date;
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function targetKey(command: Command): string {
  return command.target.type === "helm"
    ? `helm/${command.target.namespace}/${command.target.release}`
    : `compose/${command.target.project}`;
}

/**
 * 处理 cyclops 下发的指令：校验 → 去重 → 检查过期和类型 → 执行 → 回传结果。
 * 同一个目标上的指令串行执行，不同目标之间并行。
 */
export function createCommandHandler(deps: CommandHandlerDeps) {
  const now = deps.now ?? (() => new Date());
  const agentType: AgentType = deps.executor.type;
  const queues = new Map<string, Promise<void>>();

  async function publishResult(result: Result) {
    await deps.publish(
      topics.result(deps.envId, result.requestId),
      JSON.stringify(result),
      {
        retain: true,
        expirySeconds:
          result.action === "status"
            ? STATUS_RETAIN_SECONDS
            : RESULT_RETAIN_SECONDS,
      }
    );
  }

  async function finish(
    command: Pick<Command, "requestId" | "action">,
    outcome: Pick<Result, "status" | "error" | "rejected" | "snapshot">
  ) {
    const result: Result = {
      protocol: PROTOCOL_VERSION,
      requestId: command.requestId,
      action: command.action,
      finishedAt: now().toISOString(),
      ...outcome,
    };
    // status 查询不改变目标，不需要去重
    if (command.action !== "status") {
      await deps.store.save(result);
    }
    await publishResult(result);
  }

  async function execute(command: Command) {
    let seq = 0;
    const log = (line: string) => {
      const event: LogEvent = {
        requestId: command.requestId,
        seq,
        line,
        at: now().toISOString(),
      };
      // cyclops 按 (requestId, seq) 去重，seq 必须逐行递增
      seq += 1;
      deps
        .publish(
          topics.log(deps.envId, command.requestId),
          JSON.stringify(event)
        )
        .catch((error: unknown) => {
          console.error("[agent] publish log failed", describeError(error));
        });
    };

    try {
      if (command.action === "deploy") {
        await deps.executor.deploy(command.target, log);
      } else if (command.action === "uninstall") {
        await deps.executor.uninstall(command.target, log);
      }
      const snapshot = await deps.executor.status(command.target);
      await finish(command, { status: "succeeded", snapshot });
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
      (action === "deploy" || action === "uninstall" || action === "status")
    ) {
      await finish(
        { requestId, action },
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
    if (now().getTime() > new Date(command.expiresAt).getTime()) {
      return "指令已过期，未执行";
    }
    if (command.target.type !== agentType) {
      return `本环境的 agent 类型是 ${agentType}，不能执行 ${command.target.type} 目标`;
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

    const key = targetKey(command);
    const run = (queues.get(key) ?? Promise.resolve()).then(() =>
      execute(command)
    );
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
