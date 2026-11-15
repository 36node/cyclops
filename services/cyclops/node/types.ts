import type {
  KubernetesNode,
  NodeStatus as KubernetesNodeStatus,
} from "@repo/kubernetes";

export type { NodeStatus } from "@repo/kubernetes";
export type { NodeMetricSeries, NodeMetricsRange } from "@repo/prometheus";

export type Node = KubernetesNode & {
  isVirtual?: boolean;
};

export type NodeMetricKind = "cpu" | "memory";

export type TestHarnessNodeInput = {
  ageDays: number;
  diskMountpoint?: string | null;
  diskTotalBytes: number;
  diskUsedBytes: number;
  internalIp: string;
  lastBootAt?: Date | string | null;
  name: string;
  status: KubernetesNodeStatus;
};
