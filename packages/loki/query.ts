import { lokiFetch } from "./client";
import type {
  LogEntry,
  LokiDetectedLabel,
  LokiDetectedLabelsResponse,
  LokiLabelsResponse,
  LokiLabelValuesResponse,
  LokiQueryDirection,
  LokiQueryRangeResponse,
  LokiSeriesResponse,
} from "./types";

export async function listLabels(): Promise<string[]> {
  const body = await lokiFetch<LokiLabelsResponse>("/loki/api/v1/labels");
  return body.data;
}

/** 一个标签在这段时间里出现过的值；query 是流选择器，只看匹配的流 */
export async function listLabelValues(
  label: string,
  input: { query?: string; startNs: string; endNs: string }
): Promise<string[]> {
  const body = await lokiFetch<LokiLabelValuesResponse>(
    `/loki/api/v1/label/${encodeURIComponent(label)}/values`,
    {
      end: input.endNs,
      start: input.startNs,
      ...(input.query && { query: input.query }),
    }
  );
  return body.data ?? [];
}

/** 这段时间里匹配选择器的日志流，每个流是一组标签 */
export async function listSeries(input: {
  match: string;
  startNs: string;
  endNs: string;
}): Promise<Record<string, string>[]> {
  const body = await lokiFetch<LokiSeriesResponse>("/loki/api/v1/series", {
    end: input.endNs,
    "match[]": input.match,
    start: input.startNs,
  });
  return body.data ?? [];
}

export async function listDetectedLabels(input: {
  query: string;
  startNs: string;
  endNs: string;
}): Promise<LokiDetectedLabel[]> {
  const body = await lokiFetch<LokiDetectedLabelsResponse>(
    "/loki/api/v1/detected_labels",
    {
      end: input.endNs,
      query: input.query,
      start: input.startNs,
    }
  );
  return body.detectedLabels ?? [];
}

function compareNsString(left: string, right: string): number {
  if (left.length !== right.length) {
    return left.length - right.length;
  }
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function flattenStreams(body: LokiQueryRangeResponse): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const stream of body.data.result) {
    for (const [tsNs, line] of stream.values) {
      entries.push({
        line,
        stream: stream.stream,
        tsNs,
      });
    }
  }
  entries.sort((left, right) => compareNsString(left.tsNs, right.tsNs));
  return entries;
}

export async function queryRange(input: {
  query: string;
  startNs: string;
  endNs: string;
  limit?: number;
  direction?: LokiQueryDirection;
}): Promise<LogEntry[]> {
  const body = await lokiFetch<LokiQueryRangeResponse>(
    "/loki/api/v1/query_range",
    {
      direction: input.direction ?? "backward",
      end: input.endNs,
      limit: `${input.limit ?? 1000}`,
      query: input.query,
      start: input.startNs,
    }
  );
  return flattenStreams(body);
}
