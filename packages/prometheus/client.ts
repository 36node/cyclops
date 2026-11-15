import { env } from "@repo/config";

import type { PrometheusQueryResult } from "./types";

type PrometheusResponse = {
  status: "success" | "error";
  data?: PrometheusQueryResult;
  error?: string;
  errorType?: string;
};

function buildPrometheusUrl(
  pathname: string,
  params: Record<string, string> = {}
) {
  const url = new URL(pathname, env.PROMETHEUS_ENDPOINT);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url;
}

export async function promFetch<T>(
  pathname: string,
  params?: Record<string, string>
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    env.PROMETHEUS_TIMEOUT_MS
  );

  try {
    const response = await fetch(buildPrometheusUrl(pathname, params), {
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Prometheus request failed: ${response.status} ${response.statusText}`
      );
    }

    return response.json() as Promise<T>;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchPrometheusQuery(
  pathname: string,
  params: Record<string, string>
): Promise<PrometheusQueryResult> {
  const body = await promFetch<PrometheusResponse>(pathname, params);

  if (body.status !== "success" || !body.data) {
    throw new Error(
      `Prometheus query failed: ${body.errorType ?? "unknown"} ${
        body.error ?? ""
      }`.trim()
    );
  }

  return body.data;
}

export function promQuery(query: string, time?: Date) {
  return fetchPrometheusQuery("/api/v1/query", {
    query,
    ...(time ? { time: `${time.getTime() / 1000}` } : {}),
  });
}

export async function promScalar(query: string): Promise<number | null> {
  const data = await promQuery(query);
  if (data.resultType !== "vector") {
    return null;
  }

  const value = data.result[0]?.value[1];
  const numberValue = value === undefined ? Number.NaN : Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

export function promQueryRange({
  end,
  query,
  start,
  step,
}: {
  end: Date;
  query: string;
  start: Date;
  step: string;
}) {
  return fetchPrometheusQuery("/api/v1/query_range", {
    end: `${end.getTime() / 1000}`,
    query,
    start: `${start.getTime() / 1000}`,
    step,
  });
}
