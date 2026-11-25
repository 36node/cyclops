import { verifyMqttLogin } from "@repo/services/deploy";
import { NextResponse } from "next/server";

import { isMqttHookRequest, readHookBody } from "@/lib/mqtt-hook";

export const runtime = "nodejs";

/**
 * EMQX 的 HTTP 认证回调（ADR-0002 第 6 条）：agent 和 cyclops 自己连 broker 时，
 * 由这里判断账号密码。出错一律拒绝。
 */
export async function POST(request: Request) {
  if (!isMqttHookRequest(request)) {
    return NextResponse.json({ result: "deny" });
  }
  try {
    const { username, password } = await readHookBody(request);
    const { allow, superuser } = await verifyMqttLogin({ username, password });
    return NextResponse.json({
      result: allow ? "allow" : "deny",
      is_superuser: superuser,
    });
  } catch (error) {
    console.error("[mqtt] auth hook failed", error);
    return NextResponse.json({ result: "deny" });
  }
}
