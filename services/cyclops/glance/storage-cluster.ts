import { promScalar } from "@repo/prometheus";

import type { StorageClusterStatus, StorageClusterSummary } from "./types";

const CEPH_HEALTH_STATUS_QUERY = 'max(ceph_health_status{job="rook-ceph-mgr"})';

function toStorageClusterStatus(
  value: number | null
): StorageClusterStatus | null {
  if (value === null) {
    return null;
  }
  if (value >= 2) {
    return "ERROR";
  }
  if (value >= 1) {
    return "WARNING";
  }
  return "HEALTHY";
}

export async function getStorageClusterStatus(): Promise<StorageClusterSummary> {
  const value = await promScalar(CEPH_HEALTH_STATUS_QUERY);
  return {
    status: toStorageClusterStatus(value),
  };
}
