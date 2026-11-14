import { checkDbHealth, type DbHealthCheck } from "@repo/db";
import { checkRedisHealth, type RedisHealthCheck } from "@repo/redis";

export type HealthCheck = {
  ok: boolean;
  checks: {
    db: DbHealthCheck;
    redis: RedisHealthCheck;
  };
};

/**
 * 汇总 admin 依赖的基础设施健康状态：Postgres 和 Redis。
 */
export async function checkHealth(): Promise<HealthCheck> {
  const [redis, db] = await Promise.all([checkRedisHealth(), checkDbHealth()]);

  return {
    ok: redis.ok && db.ok,
    checks: { redis, db },
  };
}
