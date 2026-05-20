import { db, TaskStatus } from "@repo/db";
import { addJob } from "@repo/mq";

import { normalizePagination } from "../pagination";
import type {
  CreateTaskInput,
  ListTaskQuery,
  Paged,
  Task,
  UpdateTaskInput,
} from "./types";

// ─── Task ────────────────────────────────────────────────────────────────────

export async function createTask(input: CreateTaskInput): Promise<Task> {
  const task = await db.task.create({
    data: {
      jobId: input.jobId,
      type: input.type,
      parameters: input.parameters,
      status: input.status ?? TaskStatus.PENDING,
    },
  });

  await addJob(`${input.type}-${task.id}`, {
    source: "service",
    type: task.type,
    data: { taskId: task.id, parameters: task.parameters },
    time: new Date(),
  });

  return task as Task;
}

export async function getTask(id: string): Promise<Task | null> {
  const task = await db.task.findUnique({ where: { id } });
  return task as Task | null;
}

export async function listTasks(
  query: ListTaskQuery = {}
): Promise<Paged<Task>> {
  const { type, status } = query;
  const { offset, limit } = normalizePagination(query);

  const where = {
    ...(type !== undefined && { type }),
    ...(status !== undefined && { status }),
  };

  const [data, total] = await Promise.all([
    db.task.findMany({
      where,
      skip: offset,
      take: limit,
      orderBy: { createdAt: "desc" },
    }),
    db.task.count({ where }),
  ]);

  return { data: data as Task[], total };
}

export async function updateTask(
  id: string,
  input: UpdateTaskInput
): Promise<Task> {
  const task = await db.task.update({
    where: { id },
    data: {
      ...(input.jobId !== undefined && { jobId: input.jobId }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.startedAt !== undefined && { startedAt: input.startedAt }),
      ...(input.finishedAt !== undefined && { finishedAt: input.finishedAt }),
    },
  });
  return task as Task;
}

export async function deleteTask(id: string): Promise<void> {
  await db.task.delete({ where: { id } });
}
