export type AlertSummary = {
  alerting: number;
  normal: number;
  pending: number;
};

export type ContainerSummary = {
  failed: number;
  running: number;
  succeeded: number;
};

export type NodeStatusSummary = {
  notReady: number;
  running: number;
  unknown: number;
};

export type StorageClusterStatus = "HEALTHY" | "WARNING" | "ERROR";

export type StorageClusterSummary = {
  detail?: string;
  status: StorageClusterStatus | null;
};

export type StorageCapacitySummary = {
  availBytes: number;
  capacityBytes: number;
  usedBytes: number;
};

export type ClusterResourceSummary = {
  allocatable: number;
  capacity: number;
  limits: number;
  requests: number;
  usage: number;
};

export type OverallStatus = "healthy" | "warning" | "error";

export function getAlertOverallStatus(summary: AlertSummary): OverallStatus {
  if (summary.alerting > 0) {
    return "error";
  }
  if (summary.pending > 0) {
    return "warning";
  }
  return "healthy";
}

export function getContainerOverallStatus(
  summary: ContainerSummary
): OverallStatus {
  return summary.failed > 0 ? "error" : "healthy";
}

export function getNodeOverallStatus(
  summary: NodeStatusSummary
): OverallStatus {
  if (summary.notReady > 0) {
    return "error";
  }
  if (summary.unknown > 0) {
    return "warning";
  }
  return "healthy";
}
