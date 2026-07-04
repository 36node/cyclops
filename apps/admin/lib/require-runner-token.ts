import "server-only";

import { timingSafeEqual } from "node:crypto";

import { env } from "@/env";

const BEARER_TOKEN_PATTERN = /^Bearer\s+(.+)$/i;

export type RunnerAuthGate = { ok: true } | { ok: false; response: Response };

function unauthorizedResponse(): Response {
  return new Response(
    JSON.stringify({ code: "UNAUTHORIZED", error: "Unauthorized" }),
    {
      headers: { "Content-Type": "application/json; charset=utf-8" },
      status: 401,
    }
  );
}

function getBearerToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(BEARER_TOKEN_PATTERN);
  return match?.[1]?.trim() || null;
}

function isTokenEqual(input: string, expected: string): boolean {
  const inputBuffer = Buffer.from(input, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (inputBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(inputBuffer, expectedBuffer);
}

export function requireRunnerToken(request: Request): RunnerAuthGate {
  const expectedToken = env.CI_RUNNER_API_TOKEN;
  const token = getBearerToken(request);
  if (!(expectedToken && token)) {
    return { ok: false, response: unauthorizedResponse() };
  }
  if (!isTokenEqual(token, expectedToken)) {
    return { ok: false, response: unauthorizedResponse() };
  }
  return { ok: true };
}
