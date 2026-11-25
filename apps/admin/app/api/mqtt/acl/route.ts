import { checkMqttAcl } from "@repo/services/deploy";
import { NextResponse } from "next/server";

import { isMqttHookRequest, readHookBody } from "@/lib/mqtt-hook";

export const runtime = "nodejs";

/** EMQX 的 HTTP 授权回调：agent 只能收发自己环境的 topic（超级用户不会走到这里） */
export async function POST(request: Request) {
  if (!isMqttHookRequest(request)) {
    return NextResponse.json({ result: "deny" });
  }
  const { username, topic, action } = await readHookBody(request);
  return NextResponse.json({
    result: checkMqttAcl({ username, topic, action }) ? "allow" : "deny",
  });
}
