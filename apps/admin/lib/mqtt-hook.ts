import "server-only";

import { timingSafeEqual } from "node:crypto";

import { env } from "@repo/config";

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

/** EMQX 的认证 / 授权回调必须带上约定的 token，防止别人拿这两个接口试密码 */
export function isMqttHookRequest(request: Request): boolean {
  const expected = env.MQTT_AUTH_HOOK_TOKEN;
  const token = request.headers
    .get("authorization")
    ?.match(BEARER_PATTERN)?.[1]
    ?.trim();
  if (!(expected && token)) {
    return false;
  }
  const left = Buffer.from(token);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function readHookBody(
  request: Request
): Promise<Record<string, string | undefined>> {
  try {
    return (await request.json()) as Record<string, string | undefined>;
  } catch {
    return {};
  }
}
