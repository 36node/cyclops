import {
  type ClusterScope,
  listNodeCpuSeries,
  listNodeMemorySeries,
  type NodeMetricSeries,
  type NodeMetricsRange,
} from "@repo/prometheus";

import type { NodeMetricKind } from "./types";

export function listNodeMetrics(
  kind: NodeMetricKind,
  range: NodeMetricsRange,
  cluster?: ClusterScope
): Promise<NodeMetricSeries[]> {
  if (kind === "cpu") {
    return listNodeCpuSeries(range, cluster);
  }
  return listNodeMemorySeries(range, cluster);
}
