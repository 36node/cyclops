import type { NodeMetricsRange } from "./types";

const rangeConfig = {
  "24h": { durationMs: 24 * 60 * 60 * 1000, step: "2m" },
  "7d": { durationMs: 7 * 24 * 60 * 60 * 1000, step: "15m" },
  "30d": { durationMs: 30 * 24 * 60 * 60 * 1000, step: "1h" },
} satisfies Record<NodeMetricsRange, { durationMs: number; step: string }>;

export function getNodeMetricsRange(range: NodeMetricsRange) {
  const end = new Date();
  const config = rangeConfig[range];
  return {
    end,
    start: new Date(end.getTime() - config.durationMs),
    step: config.step,
  };
}
