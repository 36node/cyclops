import type { Node } from "@repo/services/cyclops";

export type {
  NodeMetricSeries,
  NodeMetricsRange,
  NodeStatus,
} from "@repo/services/cyclops";

export type MonitoringNode = Omit<Node, "lastBootAt"> & {
  /** 同时显示多个集群时，节点属于哪个集群 */
  cluster?: string;
  lastBootAt: string | null;
};
