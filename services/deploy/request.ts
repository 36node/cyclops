import { randomUUID } from "node:crypto";

import {
  type LogEvent,
  PROTOCOL_VERSION,
  type Result,
} from "@repo/agent-protocol";

import { publishCommand } from "./connection";
import { AgentRequestError, AgentTimeoutError } from "./errors";

/**
 * 给 agent 发一条即时指令并等它的结果（日志、describe、重启这类操作）。
 * 和部署不同：不落库，谁发起谁等结果；输出通过 onLog 逐行交给调用方。
 */

type Waiter = {
  resolve: (result: Result) => void;
  onLog?: (line: string) => void;
};

const globalState = globalThis as unknown as {
  __cyclopsAgentWaiters?: Map<string, Waiter>;
};

function waiters(): Map<string, Waiter> {
  globalState.__cyclopsAgentWaiters ??= new Map();
  return globalState.__cyclopsAgentWaiters;
}

/** 由 MQTT 监听调用。返回这行输出是否属于本实例发起的即时请求。 */
export function deliverRequestLog(event: LogEvent): boolean {
  const waiter = waiters().get(event.requestId);
  if (!waiter) {
    return false;
  }
  waiter.onLog?.(event.line);
  return true;
}

/** 由 MQTT 监听调用。返回这个结果是否属于本实例发起的即时请求。 */
export function deliverRequestResult(result: Result): boolean {
  const waiter = waiters().get(result.requestId);
  if (!waiter) {
    return false;
  }
  waiters().delete(result.requestId);
  waiter.resolve(result);
  return true;
}

export type AgentRequestOptions = {
  /** 等待结果的时间。持续跟随日志时要大于 followSeconds */
  timeoutMs?: number;
  onLog?: (line: string) => void;
};

export async function requestAgent(
  environmentId: string,
  command: { action: string; target: unknown } & Record<string, unknown>,
  options: AgentRequestOptions = {}
): Promise<Result> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const requestId = `rq_${randomUUID().replaceAll("-", "")}`;
  const now = Date.now();

  const response = new Promise<Result>((resolve, reject) => {
    waiters().set(requestId, { resolve, onLog: options.onLog });
    setTimeout(() => {
      if (waiters().delete(requestId)) {
        reject(new AgentTimeoutError());
      }
    }, timeoutMs);
  });
  try {
    await publishCommand(
      environmentId,
      {
        ...command,
        protocol: PROTOCOL_VERSION,
        requestId,
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + timeoutMs).toISOString(),
      },
      Math.ceil(timeoutMs / 1000)
    );
  } catch (error) {
    // 先删掉等待者，上面的超时回调就不会再 reject 一个没人接的 promise
    waiters().delete(requestId);
    throw error;
  }

  const result = await response;
  if (result.status !== "succeeded") {
    throw new AgentRequestError(result.error ?? "agent 执行失败");
  }
  return result;
}
