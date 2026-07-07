import type { DeployTask } from "../../task";
import { streamTaskLogs } from "../../task/task-logs-common";
import type { SseChunk } from "../application-hook";
import { db, TaskType } from "../db";
import { ApplicationTaskNotFoundError } from "./errors";

type AppTaskParams = {
  appId: string;
  taskId: string;
};

async function findApplicationOwnedTask(
  params: AppTaskParams
): Promise<DeployTask> {
  const task = await db.task.findFirst({
    select: { id: true, jobId: true, status: true },
    where: {
      id: params.taskId,
      NOT: { parameters: { equals: "uninstall", path: ["action"] } },
      parameters: { equals: params.appId, path: ["applicationId"] },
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

export function streamApplicationDeployTaskLogs(input: {
  appId: string;
  taskId: string;
  signal?: AbortSignal;
}): AsyncGenerator<SseChunk> {
  return streamTaskLogs({
    params: input,
    findTask: findApplicationOwnedTask,
    signal: input.signal,
  });
}
