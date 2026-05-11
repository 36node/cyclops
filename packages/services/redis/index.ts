import IORedis, { type Redis } from "ioredis";

import { env } from "../env";

let clientSingleton: Redis | undefined;

/**
 * 共享的 ioredis 客户端，按 packages/mq 的约定走 `REDIS_URL`。
 *
 * 简单 KV 操作（如 test harness 配置）使用此单例；BullMQ 队列继续走
 * `packages/mq`，两者共用同一个 Redis 实例但连接独立。
 */
export function getRedisClient(): Redis {
  if (!clientSingleton) {
    clientSingleton = new IORedis(env.REDIS_URL);
  }
  return clientSingleton;
}
