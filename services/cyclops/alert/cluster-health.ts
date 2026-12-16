import { env } from "@repo/config";

import type { AlertInstance } from "./instances";

export type ClusterHealth =
  | "healthy"
  | "pending"
  | "warning"
  | "critical"
  | "offline"
  | "revoked"
  | "unknown";

type Cluster = { id: string; online: boolean; revoked: boolean };
type Instance = Pick<AlertInstance, "cluster" | "severity" | "status">;

function initialHealth(
  cluster: Cluster,
  alertsAvailable: boolean
): ClusterHealth {
  if (cluster.revoked) {
    return "revoked";
  }
  if (!cluster.online) {
    return "offline";
  }
  return alertsAvailable ? "healthy" : "unknown";
}

function applyAlert(current: ClusterHealth, alert: Instance): ClusterHealth {
  if (current !== "healthy" && current !== "pending" && current !== "warning") {
    return current;
  }
  if (alert.status === "ALERTING") {
    return alert.severity?.toLowerCase() === "critical"
      ? "critical"
      : "warning";
  }
  return current === "healthy" ? "pending" : current;
}

/** 每个已登记集群只显示最严重的状态。离线时不使用可能过时的告警。 */
export function clusterHealth(
  clusters: readonly Cluster[],
  alerts: readonly Instance[] | null,
  localId: string | undefined = env.CYCLOPS_LOCAL_CLUSTER_ID
) {
  const health = new Map<string, ClusterHealth>();
  for (const cluster of clusters) {
    health.set(cluster.id, initialHealth(cluster, alerts !== null));
  }
  for (const alert of alerts ?? []) {
    const id = alert.cluster ?? localId;
    if (!id || alert.status === "NORMAL" || alert.severity === "none") {
      continue;
    }
    const current = health.get(id);
    if (current) {
      health.set(id, applyAlert(current, alert));
    }
  }
  return health;
}
