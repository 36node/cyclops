import "dotenv/config";

import { createWorker } from "@repo/services/cyclops";
import { TaskStatus, TaskType, updateTask } from "@repo/services/task";

import { handleAnsiblePlaybookApply } from "./ansible-playbook-apply";
import { handleContainerImagePush } from "./push-image";
import { persistTaskLog } from "./task-logs";

type JobPayload = {
  type: string;
  data: { taskId: string; parameters: Record<string, string> };
};

async function markTaskSucceeded(taskId: string, jobId: string) {
  await persistTaskLog(taskId, jobId);
  await updateTask(taskId, {
    status: TaskStatus.SUCCEEDED,
    finishedAt: new Date(),
  });
}

async function markTaskErrored(taskId: string, jobId: string) {
  await persistTaskLog(taskId, jobId);
  await updateTask(taskId, {
    status: TaskStatus.ERROR,
    finishedAt: new Date(),
  });
}

async function runTask(
  taskId: string,
  jobId: string,
  handler: () => Promise<void>,
  logFn: (msg: string) => Promise<void>
) {
  try {
    await handler();
    await markTaskSucceeded(taskId, jobId);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    await logFn(`Error: ${msg}`);
    await markTaskErrored(taskId, jobId);
    throw error;
  }
}

const logOf =
  (job: { log: (line: string) => Promise<number> }) => async (msg: string) => {
    console.log("runner msg", msg);
    await job.log(msg);
  };

const main = () => {
  const worker = createWorker(async (job) => {
    const { type, data } = job.data as JobPayload;
    const jobId = job.id ?? "";
    const log = logOf(job);

    await log(`Processing job ${jobId || "unknown"} type=${type}`);

    await updateTask(data.taskId, {
      status: TaskStatus.RUNNING,
      jobId,
      startedAt: new Date(),
    });

    if (type === TaskType.CONTAINER_IMAGE_PUSH) {
      await runTask(
        data.taskId,
        jobId,
        () => handleContainerImagePush(data.parameters, log),
        log
      );
      return;
    }

    if (type === TaskType.ANSIBLE_PLAYBOOK_APPLY) {
      await runTask(
        data.taskId,
        jobId,
        () => handleAnsiblePlaybookApply(data.parameters, log),
        log
      );
      return;
    }

    await log(`Unknown job type: ${type}`);
    await markTaskErrored(data.taskId, jobId);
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
