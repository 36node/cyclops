import { type Task, TaskStatus } from "@repo/db";
import { getJobLogs } from "@repo/queue";

import { getTaskLog } from "./service";

/** Server-Sent Events 的一段输出：事件或注释（保活） */
export type SseChunk =
  | { kind: "event"; event: string; data: string }
  | { kind: "comment"; comment: string };

export const POLL_INTERVAL_MS = 1000;
export const LOG_PAGE_SIZE = 100;
export const KEEPALIVE_INTERVAL_MS = 15_000;
export const TERMINAL_STATUSES = new Set<TaskStatus>([
  TaskStatus.SUCCEEDED,
  TaskStatus.ERROR,
]);

export type DeployTask = Pick<Task, "id" | "jobId" | "status">;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function statusChunk(
  event: "done" | "status",
  status: TaskStatus
): SseChunk {
  return { data: JSON.stringify({ status }), event, kind: "event" };
}

export function toLogChunk(line: string): SseChunk {
  return { data: line, event: "log", kind: "event" };
}

export function sanitizeLogEntries(
  value: unknown,
  taskId: string
): string[] | null {
  if (value === null) {
    return null;
  }

  if (!Array.isArray(value)) {
    console.error(`TaskLog ${taskId}: logs is not an array, fallback to empty`);
    return [];
  }

  const lines: string[] = [];
  let dropped = 0;
  for (const item of value) {
    if (typeof item === "string") {
      lines.push(item);
    } else {
      dropped += 1;
    }
  }

  if (dropped > 0) {
    console.error(`TaskLog ${taskId}: dropped ${dropped} non-string entries`);
  }

  return lines;
}

export async function readLiveLogPage(
  jobId: string,
  offset: number
): Promise<{ chunks: SseChunk[]; nextOffset: number }> {
  const { data } = await getJobLogs(jobId, offset, LOG_PAGE_SIZE);
  return { chunks: data.map(toLogChunk), nextOffset: offset + data.length };
}

export type TaskFinder<TParams> = (params: TParams) => Promise<DeployTask>;

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the generator keeps the live, persisted, and fallback log phases together to preserve stream ordering.
export async function* streamTaskLogs<TParams>(input: {
  params: TParams;
  findTask: TaskFinder<TParams>;
  signal?: AbortSignal;
}): AsyncGenerator<SseChunk> {
  let task = await input.findTask(input.params);
  let offset = 0;
  let lastKeepaliveAt = Date.now();

  yield statusChunk("status", task.status);

  while (!TERMINAL_STATUSES.has(task.status)) {
    if (input.signal?.aborted) {
      return;
    }

    if (task.jobId) {
      const { chunks, nextOffset } = await readLiveLogPage(task.jobId, offset);
      yield* chunks;
      offset = nextOffset;
      if (chunks.length > 0) {
        lastKeepaliveAt = Date.now();
      }
    }

    if (Date.now() - lastKeepaliveAt >= KEEPALIVE_INTERVAL_MS) {
      yield { comment: "keepalive", kind: "comment" };
      lastKeepaliveAt = Date.now();
    }

    await sleep(POLL_INTERVAL_MS);
    task = await input.findTask(input.params);
  }

  const rawPersisted = await getTaskLog(task.id);
  const persisted = sanitizeLogEntries(rawPersisted, task.id);

  if (persisted) {
    if (offset < persisted.length) {
      for (const line of persisted.slice(offset)) {
        yield toLogChunk(line);
      }
    }
  } else if (task.jobId) {
    while (true) {
      const { chunks, nextOffset } = await readLiveLogPage(task.jobId, offset);
      if (chunks.length === 0) {
        break;
      }
      yield* chunks;
      offset = nextOffset;
      if (chunks.length < LOG_PAGE_SIZE) {
        break;
      }
    }
  }

  yield statusChunk("status", task.status);
  yield statusChunk("done", task.status);
}
