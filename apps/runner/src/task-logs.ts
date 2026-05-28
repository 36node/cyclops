import { db, getJobLogs } from "@repo/services/cyclops";

const PAGE_SIZE = 200;

async function snapshotJobLogs(jobId: string): Promise<string[]> {
  if (!jobId) {
    return [];
  }

  const logs: string[] = [];
  let offset = 0;

  while (true) {
    const { data } = await getJobLogs(jobId, offset, PAGE_SIZE);
    logs.push(...data);

    if (data.length < PAGE_SIZE) {
      return logs;
    }

    offset += data.length;
  }
}

export async function persistTaskLog(
  taskId: string,
  jobId: string
): Promise<void> {
  try {
    const logs = await snapshotJobLogs(jobId);
    await db.taskLog.upsert({
      create: { logs, taskId },
      update: { logs },
      where: { taskId },
    });
  } catch (error) {
    console.error(`persistTaskLog failed for task=${taskId}:`, error);
  }
}
