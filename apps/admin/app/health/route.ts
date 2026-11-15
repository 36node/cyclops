import { checkHealth } from "@repo/services/health";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const { ok, checks } = await checkHealth();

  return NextResponse.json(
    {
      status: ok ? "ok" : "degraded",
      service: "admin",
      timestamp: new Date().toISOString(),
      checks,
    },
    {
      headers: { "Cache-Control": "no-store" },
      status: ok ? 200 : 503,
    }
  );
}
