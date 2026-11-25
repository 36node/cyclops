import { randomUUID } from "node:crypto";

import {
  PROTOCOL_VERSION,
  type Result,
  type Snapshot,
  type Target,
} from "@repo/agent-protocol";

import { publishCommand } from "./connection";
import { AgentTimeoutError } from "./errors";

const STATUS_TIMEOUT_MS = 10_000;

type Waiter = { resolve: (result: Result) => void };

const globalState = globalThis as unknown as {
  __cyclopsStatusWaiters?: Map<string, Waiter>;
};

function waiters(): Map<string, Waiter> {
  globalState.__cyclopsStatusWaiters ??= new Map();
  return globalState.__cyclopsStatusWaiters;
}

/** 由 MQTT 监听调用。返回是否是本实例发起的查询。 */
export function resolveStatusQuery(result: Result): boolean {
  const waiter = waiters().get(result.requestId);
  if (!waiter) {
    return false;
  }
  waiters().delete(result.requestId);
  waiter.resolve(result);
  return true;
}

/** 向环境的 agent 查询目标当前的工作负载快照（实时，不落库）。 */
export async function queryTargetStatus(
  environmentId: string,
  target: Target
): Promise<Snapshot> {
  const requestId = `st_${randomUUID().replaceAll("-", "")}`;
  const now = Date.now();

  const response = new Promise<Result>((resolve, reject) => {
    waiters().set(requestId, { resolve });
    setTimeout(() => {
      if (waiters().delete(requestId)) {
        reject(new AgentTimeoutError());
      }
    }, STATUS_TIMEOUT_MS);
  });

  try {
    await publishCommand(
      environmentId,
      {
        protocol: PROTOCOL_VERSION,
        requestId,
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + STATUS_TIMEOUT_MS).toISOString(),
        action: "status",
        target,
      },
      Math.ceil(STATUS_TIMEOUT_MS / 1000)
    );
  } catch (error) {
    waiters().delete(requestId);
    throw error;
  }

  const result = await response;
  if (result.status !== "succeeded" || !result.snapshot) {
    throw new Error(result.error ?? "查询状态失败");
  }
  return result.snapshot;
}
