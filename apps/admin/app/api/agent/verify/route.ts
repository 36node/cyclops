import { verifyAgentCredential } from "@repo/services/deploy";
import { NextResponse } from "next/server";

import { isMqttHookRequest, readHookBody } from "@/lib/mqtt-hook";

export const runtime = "nodejs";

/**
 * gateway 校验 agent 的 `cya_` 凭证（ADR-0002 第 7 条、ADR-0008）。
 * 请求和返回的格式沿用 EMQX 的 HTTP 认证回调，gateway 不用改。出错一律拒绝。
 */
export async function POST(request: Request) {
  if (!isMqttHookRequest(request)) {
    return NextResponse.json({ result: "deny" });
  }
  try {
    const { username, password } = await readHookBody(request);
    const envId = await verifyAgentCredential({ username, password });
    return NextResponse.json({
      result: envId ? "allow" : "deny",
      is_superuser: false,
    });
  } catch (error) {
    console.error("[agent] verify credential failed", error);
    return NextResponse.json({ result: "deny" });
  }
}
