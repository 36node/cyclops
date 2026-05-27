import "server-only";

import { headers } from "next/headers";

import { env } from "@/env";

const TRAILING_SLASHES_PATTERN = /\/+$/;

function stripTrailingSlash(value: string) {
  return value.replace(TRAILING_SLASHES_PATTERN, "");
}

function assertHttpUrl(value: string) {
  const url = new URL(value);
  if (!(url.protocol === "http:" || url.protocol === "https:")) {
    throw new Error("WEBHOOK_PUBLIC_BASE_URL must use http or https");
  }
}

/**
 * Resolve the public base URL for webhook endpoints.
 * Priority: WEBHOOK_PUBLIC_BASE_URL env > x-forwarded-host/host header.
 */
export async function resolveWebhookBaseUrl(): Promise<string> {
  if (env.WEBHOOK_PUBLIC_BASE_URL) {
    assertHttpUrl(env.WEBHOOK_PUBLIC_BASE_URL);
    return stripTrailingSlash(env.WEBHOOK_PUBLIC_BASE_URL);
  }

  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  if (!host) {
    throw new Error("无法解析当前请求 host，无法生成 web-hook 地址");
  }
  const protocol =
    headerList.get("x-forwarded-proto") ??
    (host.startsWith("localhost") ? "http" : "https");
  const baseUrl = `${protocol}://${host}`;
  assertHttpUrl(baseUrl);
  return stripTrailingSlash(baseUrl);
}

export async function resolveAbsoluteWebhookUrl(relativePath: string) {
  const base = await resolveWebhookBaseUrl();
  const path = relativePath.startsWith("/") ? relativePath : `/${relativePath}`;
  return `${base}${path}`;
}
