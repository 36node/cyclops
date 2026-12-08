import {
  AgentCredentialInvalidError,
  isMqttJwtConfigured,
  issueAgentMqttToken,
} from "@repo/services/deploy";
import { NextResponse } from "next/server";
import z from "zod";

export const runtime = "nodejs";

const BASIC_PATTERN = /^Basic\s+(.+)$/i;

const bodySchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

/** 凭证放在 Basic 认证头里，或者 JSON body 的 username、password */
async function readCredential(
  request: Request
): Promise<z.infer<typeof bodySchema> | undefined> {
  const basic = request.headers.get("authorization")?.match(BASIC_PATTERN)?.[1];
  if (basic) {
    const decoded = Buffer.from(basic.trim(), "base64").toString("utf8");
    // 用户名是 agent:<集群 id>，自己带冒号；凭证里没有冒号
    const separator = decoded.lastIndexOf(":");
    if (separator > 0) {
      return {
        username: decoded.slice(0, separator),
        password: decoded.slice(separator + 1),
      };
    }
    return;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  return parsed.success ? parsed.data : undefined;
}

const unauthorized = () =>
  NextResponse.json({ error: "凭证无效" }, { status: 401 });

/**
 * agent 用登记集群时签发的 `cya_` 凭证换 MQTT JWT（ADR-0008）。
 * 返回 `{ token, expiresIn, topicRoot }`；凭证错误、集群不存在或已吊销一律 401，不区分原因。
 * 没配 MQTT_JWT_SECRET 时返回 404，和旧版控制端一样：agent 退回直接拿凭证连 broker。
 */
export async function POST(request: Request) {
  if (!isMqttJwtConfigured()) {
    return NextResponse.json({ error: "未启用 MQTT JWT" }, { status: 404 });
  }
  const credential = await readCredential(request);
  if (!credential) {
    return unauthorized();
  }
  try {
    const token = await issueAgentMqttToken(credential);
    return NextResponse.json(token, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    if (error instanceof AgentCredentialInvalidError) {
      return unauthorized();
    }
    console.error("[agent] issue MQTT token failed", error);
    return NextResponse.json({ error: "签发失败" }, { status: 500 });
  }
}
