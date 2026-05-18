import { checkDbHealth } from "@repo/services/cyclops/db";
import { checkRedisHealth } from "@repo/services/redis";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const [redis, db] = await Promise.all([checkRedisHealth(), checkDbHealth()]);
  const ok = redis.ok && db.ok;

  return NextResponse.json(
    {
      status: ok ? "ok" : "degraded",
      service: "admin",
      timestamp: new Date().toISOString(),
      checks: { redis, db },
    },
    {
      headers: { "Cache-Control": "no-store" },
      status: ok ? 200 : 503,
    }
  );
}
