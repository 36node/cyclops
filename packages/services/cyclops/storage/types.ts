import type { CephStorageNode, CephStorageNodeStatus } from "../../ceph";

export type { NodeMetricSeries, NodeMetricsRange } from "../../prometheus";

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
