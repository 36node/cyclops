import { addJob, getJobLogs } from "@repo/services/cyclops";

const main = async () => {
  const job = await addJob("ping", {
    source: "/tests/ping",
    type: "ping",
    data: { random: Math.round(Math.random() * 100) },
    time: new Date(),
  });

  while (true) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const logs = await getJobLogs(job.id);
    console.info(logs);
  }
};

try {
  await main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
