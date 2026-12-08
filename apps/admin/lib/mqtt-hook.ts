import "server-only";

import { timingSafeEqual } from "node:crypto";

import { env } from "@repo/config";

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

let warnedLegacyName = false;

/** 回调 token：GATEWAY_AUTH_TOKEN，过渡期也认旧名 MQTT_AUTH_HOOK_TOKEN */
function callbackToken(): string | undefined {
  if (env.GATEWAY_AUTH_TOKEN) {
    return env.GATEWAY_AUTH_TOKEN;
  }
  if (env.MQTT_AUTH_HOOK_TOKEN && !warnedLegacyName) {
    warnedLegacyName = true;
    console.warn(
      "[mqtt] MQTT_AUTH_HOOK_TOKEN 已改名为 GATEWAY_AUTH_TOKEN，旧名在过渡期后不再支持"
    );
  }
  return env.MQTT_AUTH_HOOK_TOKEN;
}

/**
 * gateway 校验 agent 凭证、过渡期 EMQX 的认证 / 授权回调，都必须带上约定的 token，
 * 防止别人拿这些接口试密码
 */
export function isMqttHookRequest(request: Request): boolean {
  const expected = callbackToken();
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
