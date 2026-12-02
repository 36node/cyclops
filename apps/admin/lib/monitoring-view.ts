import {
  type MonitoringView,
  resolveMonitoringView,
} from "@repo/services/cyclops";
import { listEnvironments } from "@repo/services/deploy";

import { env } from "@/env";

/** URL 里的 `env` 参数可能重复出现，取第一个 */
function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * 监控页面按哪个集群查（见 services 的 resolveMonitoringView）。
 * selected 是 URL 的 `env` 参数：和顶栏的集群切换器、部署页面用同一个。
 */
export async function loadMonitoringView(
  selected?: string | string[]
): Promise<MonitoringView> {
  const registered =
    env.CYCLOPS_DEPLOY_ENABLED === "true"
      ? (await listEnvironments()).map(({ id, online }) => ({ id, online }))
      : [];
  return resolveMonitoringView(registered, first(selected));
}

/** 给站内链接带上当前集群，切换页面时不丢 */
export function withCluster(href: string, view: MonitoringView): string {
  if (view.mode !== "cluster") {
    return href;
  }
  const separator = href.includes("?") ? "&" : "?";
  return `${href}${separator}env=${encodeURIComponent(view.cluster.id)}`;
}
