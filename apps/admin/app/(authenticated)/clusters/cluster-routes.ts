import { type ClusterHealth, clusterHealth } from "@repo/services/cyclops";
import type { EnvironmentSummary } from "@repo/services/deploy";

import type { RouteItem } from "@/types/route";
import { loadSidebarAlerts } from "../sidebar-alerts";

const INDICATORS: Record<
  ClusterHealth,
  Pick<RouteItem, "status" | "statusText">
> = {
  healthy: { status: "ok", statusText: "正常" },
  pending: { status: "warn", statusText: "告警判定中" },
  warning: { status: "warn", statusText: "有告警" },
  critical: { status: "bad", statusText: "严重告警" },
  offline: { status: "off", statusText: "agent 离线" },
  revoked: { status: "off", statusText: "agent 凭证已吊销" },
  unknown: { status: "off", statusText: "agent 在线，告警状态未知" },
};

export async function getClusterRoutes(
  environments: EnvironmentSummary[]
): Promise<RouteItem[]> {
  const alerts = environments.some((item) => item.online)
    ? await loadSidebarAlerts()
    : null;
  const health = clusterHealth(environments, alerts);
  return environments.map(({ id, revoked }) => ({
    title: revoked ? `${id}（已吊销）` : id,
    href: `/clusters/${encodeURIComponent(id)}`,
    ...INDICATORS[health.get(id) ?? "unknown"],
  }));
}
