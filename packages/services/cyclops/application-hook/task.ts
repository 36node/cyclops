import { db, type Task, TaskStatus, TaskType } from "../db";
import { getJobLogs } from "../mq";
import {
  ApplicationHookNotFoundError,
  ApplicationHookTaskNotFoundError,
} from "./errors";
import { findApplicationIdByHookToken } from "./token";

const POLL_INTERVAL_MS = 1000;
const LOG_PAGE_SIZE = 100;
const KEEPALIVE_INTERVAL_MS = 15_000;
const TERMINAL_STATUSES = new Set<TaskStatus>([
  TaskStatus.SUCCEEDED,
  TaskStatus.ERROR,
]);

export type SseChunk =
  | { kind: "event"; event: string; data: string }
  | { kind: "comment"; comment: string };

async function resolveApplicationIdOrThrow(hookToken: string): Promise<string> {
  const applicationId = await findApplicationIdByHookToken(hookToken);
  if (!applicationId) {
    throw new ApplicationHookNotFoundError();
  }
  return applicationId;
}

async function findHookOwnedTask(input: {
  hookToken: string;
  taskId: string;
}): Promise<Task> {
  const applicationId = await resolveApplicationIdOrThrow(input.hookToken);
  const task = await db.task.findFirst({
    where: {
      id: input.taskId,
      parameters: { path: ["applicationId"], equals: applicationId },
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });

  if (!task) {
    throw new ApplicationHookTaskNotFoundError();
  }
  return task;
}

export function getApplicationHookTask(input: {
  hookToken: string;
  taskId: string;
}): Promise<Task> {
  return findHookOwnedTask(input);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function statusChunk(event: "done" | "status", status: TaskStatus): SseChunk {
  return {
    data: JSON.stringify({ status }),
    event,
    kind: "event",
  };
}

async function readLogPage(
  jobId: string,
  offset: number
): Promise<{ chunks: SseChunk[]; nextOffset: number }> {
  const { data } = await getJobLogs(jobId, offset, LOG_PAGE_SIZE);
  return {
    chunks: data.map((line) => ({ data: line, event: "log", kind: "event" })),
    nextOffset: offset + data.length,
  };
}

function readTaskLogPage(
  task: Task,
  offset: number
): Promise<{ chunks: SseChunk[]; nextOffset: number }> {
  if (!task.jobId) {
    return Promise.resolve({ chunks: [], nextOffset: offset });
  }
  return readLogPage(task.jobId, offset);
}

async function* drainRemainingLogs(
  jobId: string,
  initialOffset: number
): AsyncGenerator<SseChunk> {
  let offset = initialOffset;

  while (true) {
    const { chunks, nextOffset } = await readLogPage(jobId, offset);
    if (chunks.length === 0) {
      return;
    }
    yield* chunks;
    offset = nextOffset;
    if (chunks.length < LOG_PAGE_SIZE) {
      return;
    }
  }
}

export async function* streamApplicationHookTaskLogs(input: {
  hookToken: string;
  taskId: string;
  signal?: AbortSignal;
}): AsyncGenerator<SseChunk> {
  let task = await findHookOwnedTask(input);
  let offset = 0;
  let lastKeepaliveAt = Date.now();

  yield statusChunk("status", task.status);

  while (!TERMINAL_STATUSES.has(task.status)) {
    if (input.signal?.aborted) {
      return;
    }

    const { chunks, nextOffset } = await readTaskLogPage(task, offset);
    yield* chunks;
    offset = nextOffset;
    if (chunks.length > 0) {
      lastKeepaliveAt = Date.now();
    }

    if (Date.now() - lastKeepaliveAt >= KEEPALIVE_INTERVAL_MS) {
      yield { comment: "keepalive", kind: "comment" };
      lastKeepaliveAt = Date.now();
    }

    await sleep(POLL_INTERVAL_MS);
    task = await findHookOwnedTask(input);
  }

  if (task.jobId) {
    yield* drainRemainingLogs(task.jobId, offset);
  }

  yield statusChunk("status", task.status);
  yield statusChunk("done", task.status);
}
