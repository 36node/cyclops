import { getTaskLog } from "../../task";
import type { SseChunk } from "../application-hook";
import { db, type Task, TaskStatus, TaskType } from "../db";
import { getJobLogs } from "../mq";
import { ApplicationTaskNotFoundError } from "./errors";

const POLL_INTERVAL_MS = 1000;
const LOG_PAGE_SIZE = 100;
const KEEPALIVE_INTERVAL_MS = 15_000;
const TERMINAL_STATUSES = new Set<TaskStatus>([
  TaskStatus.SUCCEEDED,
  TaskStatus.ERROR,
]);

type DeployTask = Pick<Task, "id" | "jobId" | "status">;

async function findApplicationOwnedTask(input: {
  appId: string;
  taskId: string;
}): Promise<DeployTask> {
  const task = await db.task.findFirst({
    select: { id: true, jobId: true, status: true },
    where: {
      id: input.taskId,
      NOT: { parameters: { equals: "uninstall", path: ["action"] } },
      parameters: { equals: input.appId, path: ["applicationId"] },
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
  if (!task) {
    throw new ApplicationTaskNotFoundError();
  }
  return task;
}

export function getApplicationDeployTask(input: {
  appId: string;
  taskId: string;
}): Promise<DeployTask> {
  return findApplicationOwnedTask(input);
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

function toLogChunk(line: string): SseChunk {
  return { data: line, event: "log", kind: "event" };
}

function sanitizeLogEntries(value: unknown, taskId: string): string[] | null {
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

async function readLiveLogPage(
  jobId: string,
  offset: number
): Promise<{ chunks: SseChunk[]; nextOffset: number }> {
  const { data } = await getJobLogs(jobId, offset, LOG_PAGE_SIZE);
  return {
    chunks: data.map(toLogChunk),
    nextOffset: offset + data.length,
  };
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the generator keeps the live, persisted, and fallback log phases together to preserve stream ordering.
export async function* streamApplicationDeployTaskLogs(input: {
  appId: string;
  taskId: string;
  signal?: AbortSignal;
}): AsyncGenerator<SseChunk> {
  let task = await findApplicationOwnedTask(input);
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
    task = await findApplicationOwnedTask(input);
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
