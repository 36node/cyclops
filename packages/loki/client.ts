import { env } from "@repo/config";

export function buildLokiUrl(
  pathname: string,
  params: Record<string, string> = {}
) {
  const url = new URL(pathname, env.LOKI_ENDPOINT);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url;
}

export function buildLokiHeaders(): HeadersInit | undefined {
  if (!env.LOKI_BASIC_AUTH) {
    return;
  }
  const encoded = Buffer.from(env.LOKI_BASIC_AUTH, "utf8").toString("base64");
  return { Authorization: `Basic ${encoded}` };
}

export async function lokiFetch<T>(
  pathname: string,
  params?: Record<string, string>
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.LOKI_TIMEOUT_MS);

  try {
    const response = await fetch(buildLokiUrl(pathname, params), {
      cache: "no-store",
      headers: buildLokiHeaders(),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Loki request failed: ${response.status} ${response.statusText}`
      );
    }

    return response.json() as Promise<T>;
  } finally {
    clearTimeout(timeout);
  }
}

export async function lokiPush(
  streams: Array<{
    stream: Record<string, string>;
    values: [string, string][];
  }>
): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.LOKI_TIMEOUT_MS);

  try {
    const url = new URL("/loki/api/v1/push", env.LOKI_ENDPOINT);
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...buildLokiHeaders(),
      },
      body: JSON.stringify({ streams }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(
        `Loki push failed: ${response.status} ${response.statusText} ${text}`
      );
    }
  } finally {
    clearTimeout(timeout);
  }
}
