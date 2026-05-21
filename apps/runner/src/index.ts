import { createWorker } from "@repo/services/cyclops";
import { TaskStatus, TaskType, updateTask } from "@repo/services/task";

import { handleAnsiblePlaybookApply } from "./ansible-playbook-apply";
import { handleContainerImagePush } from "./push-image";

type JobPayload = {
  type: string;
  data: { taskId: string; parameters: Record<string, string> };
};

async function markTaskSucceeded(taskId: string) {
  await updateTask(taskId, {
    status: TaskStatus.SUCCEEDED,
    finishedAt: new Date(),
  });
}

async function markTaskErrored(taskId: string) {
  await updateTask(taskId, {
    status: TaskStatus.ERROR,
    finishedAt: new Date(),
  });
}

async function runTask(
  taskId: string,
  handler: () => Promise<void>,
  logFn: (msg: string) => void
) {
  try {
    await handler();
    await markTaskSucceeded(taskId);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logFn(`Error: ${msg}`);
    await markTaskErrored(taskId);
    throw error;
  }
}

const main = () => {
  const worker = createWorker(async (job) => {
    const { type, data } = job.data as JobPayload;

    job.log(`Processing job ${job.id ?? "unknown"} type=${type}`);

    await updateTask(data.taskId, {
      status: TaskStatus.RUNNING,
      jobId: job.id ?? "",
      startedAt: new Date(),
    });

    if (type === TaskType.CONTAINER_IMAGE_PUSH) {
      await runTask(
        data.taskId,
        () => handleContainerImagePush(data.parameters, (msg) => job.log(msg)),
        (msg) => job.log(msg)
      );
      return;
    }

    if (type === TaskType.ANSIBLE_PLAYBOOK_APPLY) {
      await runTask(
        data.taskId,
        () =>
          handleAnsiblePlaybookApply(data.parameters, (msg) => job.log(msg)),
        (msg) => job.log(msg)
      );
      return;
    }

    job.log(`Unknown job type: ${type}`);
    await markTaskErrored(data.taskId);
  });

  worker.on("completed", (job) => {
    job.log(`Completed job ${job.id ?? "unknown"} (${job.name})`);
  });

  console.info("Cyclops runner is listening for MQ messages");
};

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
