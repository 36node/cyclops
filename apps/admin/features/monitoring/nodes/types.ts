import type { Node } from "@repo/services/cyclops";

export type {
  NodeMetricSeries,
  NodeMetricsRange,
  NodeStatus,
} from "@repo/services/cyclops";

export type MonitoringNode = Omit<Node, "lastBootAt"> & {
  lastBootAt: string | null;
};
