import { createWorker } from "@repo/services/cyclops";

const main = () => {
  const worker = createWorker(async (job) => {
    job.log(`Processing job ${job.id ?? "unknown"} (${job.name})`);
    return await Promise.resolve();
  });

  worker.on("completed", (job) => {
    job.log(`Processed job ${job.id ?? "unknown"} (${job.name})`);
  });

  console.info("Cyclops runner is listening for MQ messages");
};

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
