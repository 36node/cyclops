import type { SseChunk } from "../cyclops/application-hook";
import { db, TaskType } from "../cyclops/db";
import type { DeployTask } from "../task";
import { streamTaskLogs } from "../task/task-logs-common";

export class ContainerPushTaskNotFoundError extends Error {
  constructor() {
    super("Task not found or does not belong to the specified project/image");
    this.name = "ContainerPushTaskNotFoundError";
  }
}

type ContainerPushParams = {
  taskId: string;
  projectName: string;
  imageName: string;
};

async function findContainerPushTask(
  params: ContainerPushParams
): Promise<DeployTask> {
  const task = await db.task.findFirst({
    select: { id: true, jobId: true, status: true },
    where: {
      id: params.taskId,
      type: TaskType.CONTAINER_IMAGE_PUSH,
      AND: [
        {
          parameters: { equals: params.projectName, path: ["projectName"] },
        },
        {
          parameters: { equals: params.imageName, path: ["imageName"] },
        },
      ],
    },
  });
  if (!task) {
    throw new ContainerPushTaskNotFoundError();
  }
  return task;
}

export function streamContainerPushTaskLogs(input: {
  taskId: string;
  projectName: string;
  imageName: string;
  signal?: AbortSignal;
}): AsyncGenerator<SseChunk> {
  return streamTaskLogs({
    params: input,
    findTask: findContainerPushTask,
    signal: input.signal,
  });
}
