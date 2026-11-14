import type { CephStorageNode, CephStorageNodeStatus } from "@repo/ceph";

export type { NodeMetricSeries, NodeMetricsRange } from "@repo/prometheus";

export type StorageNodeStatus = CephStorageNodeStatus;

export type StorageNode = CephStorageNode & {
  isVirtual?: boolean;
};

export type TestHarnessStorageNodeInput = {
  capacityBytes: number;
  name: string;
  status: StorageNodeStatus;
  usedBytes: number;
};
