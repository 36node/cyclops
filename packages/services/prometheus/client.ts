import { env } from "../env";
import type { PrometheusQueryResult } from "./types";

type PrometheusResponse = {
  status: "success" | "error";
  data?: PrometheusQueryResult;
  error?: string;
  errorType?: string;
};

function buildPrometheusUrl(pathname: string, params: Record<string, string>) {
  const url = new URL(pathname, env.PROMETHEUS_ENDPOINT);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url;
}

async function fetchPrometheus(
  pathname: string,
  params: Record<string, string>
): Promise<PrometheusQueryResult> {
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

    const body = (await response.json()) as PrometheusResponse;
    if (body.status !== "success" || !body.data) {
      throw new Error(
        `Prometheus query failed: ${body.errorType ?? "unknown"} ${
          body.error ?? ""
        }`.trim()
      );
    }

    return body.data;
  } finally {
    clearTimeout(timeout);
  }
}

export function promQuery(query: string, time?: Date) {
  return fetchPrometheus("/api/v1/query", {
    query,
    ...(time ? { time: `${time.getTime() / 1000}` } : {}),
  });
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
  return fetchPrometheus("/api/v1/query_range", {
    end: `${end.getTime() / 1000}`,
    query,
    start: `${start.getTime() / 1000}`,
    step,
  });
}
