import { queryRange } from "@repo/loki";

import { getMessageStreamConfigs } from "./config";
import type { Message, MessageStream } from "./types";

const DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1000; // 24h

function nowNs(): string {
  return `${Date.now()}000000`;
}

function msBefore(ms: number): string {
  return `${Date.now() - ms}000000`;
}

function escapeLogqlLabelValue(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

function buildTopicQuery(topic: string, namespace?: string): string {
  return `{topic="${escapeLogqlLabelValue(topic)}"${
    namespace ? `,namespace="${escapeLogqlLabelValue(namespace)}"` : ""
  }}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMessage(line: string): Message | null {
  try {
    const parsed = JSON.parse(line) as unknown;

    if (!isRecord(parsed)) {
      return null;
    }

    const { collectedAt, data, id, source } = parsed;

    if (
      typeof id !== "string" ||
      id.length === 0 ||
      typeof source !== "string" ||
      typeof collectedAt !== "string" ||
      Number.isNaN(Date.parse(collectedAt))
    ) {
      return null;
    }

    return {
      collectedAt,
      data,
      id,
      source,
    };
  } catch {
    return null;
  }
}

export async function listMessageStreams(
  namespace?: string,
  lookbackMs?: number
): Promise<MessageStream[]> {
  const streams = await getMessageStreamConfigs();

  if (!streams.length) {
    return [];
  }

  const ret = await Promise.all(
    streams.map(async (stream) => {
      const name = stream.name ?? stream.topic;
      const query = buildTopicQuery(stream.topic, namespace);
      const entries = await queryRange({
        query,
        startNs: msBefore(lookbackMs ?? DEFAULT_LOOKBACK_MS),
        endNs: nowNs(),
        limit: 1,
        direction: "backward",
      });

      if (entries.length === 0) {
        return { id: stream.id, name, latestAt: "" };
      }

      const entry = entries[0];
      try {
        const parsed = JSON.parse(entry.line) as {
          collectedAt: string;
        };
        return {
          id: stream.id,
          name,
          latestAt: parsed.collectedAt,
        };
      } catch {
        return { id: stream.id, name, latestAt: "" };
      }
    })
  );

  return ret;
}

export async function listMessages(
  topic: string,
  namespace?: string,
  opts?: { lookbackMs?: number; limit?: number }
): Promise<Message[]> {
  const entries = await queryRange({
    query: buildTopicQuery(topic, namespace),
    startNs: msBefore(opts?.lookbackMs ?? DEFAULT_LOOKBACK_MS),
    endNs: nowNs(),
    limit: opts?.limit ?? 1000,
    direction: "backward",
  });

  return entries
    .map((entry) => parseMessage(entry.line))
    .filter((message): message is Message => message !== null)
    .sort(
      (left, right) =>
        Date.parse(right.collectedAt) - Date.parse(left.collectedAt)
    );
}

export async function checkMessageStreams() {
  const streams = await getMessageStreamConfigs();
  return streams.length > 0;
}
