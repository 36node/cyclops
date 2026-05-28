import { env } from "../env";
import { queryRange } from "../loki";
import type { MessageStream } from "./types";

const DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1000; // 24h

function nowNs(): string {
  return `${Date.now()}000000`;
}

function msBefore(ms: number): string {
  return `${Date.now() - ms}000000`;
}

export async function listMessageStreams(
  topics: string[],
  namespace?: string,
  lookbackMs?: number
): Promise<MessageStream[]> {
  if (!topics.length) {
    return [];
  }

  const ret = await Promise.all(
    topics.map(async (topic) => {
      const query = `{topic="${topic}"${namespace ? `,namespace="${namespace}"` : ""}}`;
      const entries = await queryRange({
        query,
        startNs: msBefore(lookbackMs ?? DEFAULT_LOOKBACK_MS),
        endNs: nowNs(),
        limit: 1,
        direction: "backward",
      });

      if (entries.length === 0) {
        return { name: topic, latestAt: "" };
      }

      const entry = entries[0];
      try {
        const parsed = JSON.parse(entry.line) as {
          collectedAt: string;
        };
        return {
          name: topic,
          latestAt: parsed.collectedAt,
        };
      } catch {
        return { name: topic, latestAt: "" };
      }
    })
  );

  return ret.filter((item) => item.latestAt);
}

export function checkMessageStreams() {
  const topics = env.MQTT_TOPICS.split(";")
    .map((t) => t.trim())
    .filter((t) => t);

  if (topics.length === 0) {
    return false;
  }

  return true;
}
