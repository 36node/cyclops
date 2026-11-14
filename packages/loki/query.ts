import { lokiFetch } from "./client";
import type {
  LogEntry,
  LokiDetectedLabel,
  LokiDetectedLabelsResponse,
  LokiLabelsResponse,
  LokiQueryDirection,
  LokiQueryRangeResponse,
} from "./types";

export async function listLabels(): Promise<string[]> {
  const body = await lokiFetch<LokiLabelsResponse>("/loki/api/v1/labels");
  return body.data;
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
