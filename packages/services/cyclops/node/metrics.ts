import {
  listNodeCpuSeries,
  listNodeMemorySeries,
  type NodeMetricSeries,
  type NodeMetricsRange,
} from "@repo/prometheus";

import type { NodeMetricKind } from "./types";

export function listNodeMetrics(
  kind: NodeMetricKind,
  range: NodeMetricsRange
): Promise<NodeMetricSeries[]> {
  if (kind === "cpu") {
    return listNodeCpuSeries(range);
  }
  return listNodeMemorySeries(range);
}
