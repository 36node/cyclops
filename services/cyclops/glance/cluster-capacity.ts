import { promScalar } from "@repo/prometheus";

import type { StorageCapacitySummary } from "./types";

const CEPH_CLUSTER_CAPACITY_QUERY =
  'sum(ceph_cluster_total_bytes{job="rook-ceph-mgr"})';
const CEPH_CLUSTER_USED_QUERY =
  'sum(ceph_cluster_total_used_bytes{job="rook-ceph-mgr"})';

function bytes(value: number | null) {
  return Math.max(0, value ?? 0);
}

export async function getStorageCapacitySummary(): Promise<StorageCapacitySummary> {
  const [capacity, used] = await Promise.all([
    promScalar(CEPH_CLUSTER_CAPACITY_QUERY),
    promScalar(CEPH_CLUSTER_USED_QUERY),
  ]);
  const capacityBytes = bytes(capacity);
  const usedBytes = bytes(used);

  return {
    availBytes: Math.max(0, capacityBytes - usedBytes),
    capacityBytes,
    usedBytes,
  };
}
