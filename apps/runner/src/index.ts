import { createWorker } from "@repo/services/cyclops";
import { TaskStatus, TaskType, updateTask } from "@repo/services/task";

import { handleContainerImagePush } from "./push-image";

type JobPayload = {
  type: string;
  data: { taskId: string; parameters: Record<string, string> };
};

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
      try {
        await handleContainerImagePush(data.parameters, (msg) => job.log(msg));
        await updateTask(data.taskId, {
          status: TaskStatus.SUCCEEDED,
          finishedAt: new Date(),
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        job.log(`Error: ${msg}`);
        await updateTask(data.taskId, {
          status: TaskStatus.ERROR,
          finishedAt: new Date(),
        });
        throw error;
      }
      return;
    }

    job.log(`Unknown job type: ${type}`);
    await updateTask(data.taskId, {
      status: TaskStatus.ERROR,
    });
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
