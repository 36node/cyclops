"use server";

import {
  getApplicationInstanceLogs,
  getApplicationServiceLogs,
  type LogEntry,
  type LogQueryMode,
} from "@repo/services/cyclops";

const DEFAULT_POLL_LIMIT = 500;
const NS_PER_MS = 1_000_000n;

function nowNs(): string {
  return (BigInt(Date.now()) * NS_PER_MS).toString();
}

export type PollInstanceLogsInput = {
  appId: string;
  serviceName: string;
  instanceName: string;
  sinceNs: string;
  limit?: number;
};

export type PollInstanceLogsResult = {
  entries: LogEntry[];
  mode: LogQueryMode;
  lastNs: string;
};

export async function pollInstanceLogsAction(
  input: PollInstanceLogsInput
): Promise<PollInstanceLogsResult> {
  try {
    const startNs = (BigInt(input.sinceNs) + 1n).toString();
    const endNs = nowNs();
    const result = await getApplicationInstanceLogs({
      appId: input.appId,
      endNs,
      instanceName: input.instanceName,
      limit: input.limit ?? DEFAULT_POLL_LIMIT,
      serviceName: input.serviceName,
      startNs,
    });
    if (!result) {
      throw new Error("Application instance not found");
    }
    const { entries, mode, lastNs } = result;
    return {
      entries,
      lastNs: lastNs ?? input.sinceNs,
      mode,
    };
  } catch (error) {
    console.error("[pollInstanceLogsAction] failed to poll logs", error);
    throw new Error("拉取日志失败");
  }
}

export type PollServiceLogsInput = {
  appId: string;
  serviceName: string;
  sinceNs: string;
  limit?: number;
};

export async function pollServiceLogsAction(
  input: PollServiceLogsInput
): Promise<PollInstanceLogsResult> {
  try {
    const startNs = (BigInt(input.sinceNs) + 1n).toString();
    const endNs = nowNs();
    const result = await getApplicationServiceLogs({
      appId: input.appId,
      endNs,
      limit: input.limit ?? DEFAULT_POLL_LIMIT,
      serviceName: input.serviceName,
      startNs,
    });
    if (!result) {
      throw new Error("Application service not found");
    }
    const { entries, mode, lastNs } = result;
    return {
      entries,
      lastNs: lastNs ?? input.sinceNs,
      mode,
    };
  } catch (error) {
    console.error("[pollServiceLogsAction] failed to poll logs", error);
    throw new Error("拉取日志失败");
  }
}
