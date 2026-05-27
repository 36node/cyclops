/**
 * BullMQ Client
 *
 * 仅供 services/cyclops 等服务使用
 * 前端应用（admin）不应直接导入此模块
 */
import {
  type ConnectionOptions,
  type JobJson,
  type Processor,
  Queue,
  Worker,
} from "bullmq";

const queueName = process.env.BULL_QUEUE_NAME ?? "cyclops";
const redisOptions: ConnectionOptions = {
  url: process.env.REDIS_URL ?? "redis://localhost:6379",
};

let queueSingleton: Queue | undefined;

const getQueue = (): Queue => {
  if (!queueSingleton) {
    queueSingleton = new Queue(queueName, { connection: redisOptions });
  }
  return queueSingleton;
};

export type JobData = {
  source: string;
  type: string;
  data: Record<string, unknown>;
  time: Date;
};

export const addJob = async (name: string, data: JobData): Promise<JobJson> => {
  const queue = getQueue();
  const job = await queue.add(name, data);
  return job.asJSON();
};

export const getJobLogs = async (
  jobId: string,
  offset = 0,
  limit = 10
): Promise<{ total: number; data: string[] }> => {
  const queue = getQueue();
  const res = await queue.getJobLogs(jobId, offset, offset + limit - 1);
  return {
    // Redis 中该 job 的全量日志条数；不要作为下一页游标使用，请用 `offset + data.length`。
    total: res.count,
    data: res.logs,
  };
};

export const createWorker = (processor: Processor): Worker =>
  new Worker(queueName, processor, {
    connection: redisOptions,
    concurrency: 1,
  });
