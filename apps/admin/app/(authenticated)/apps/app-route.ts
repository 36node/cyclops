import type { AppSidebarStatus } from "@repo/services/cyclops";
import type { AppSummary } from "@repo/services/deploy";

import { appStatusLabel } from "@/features/apps/status";
import type { RouteItem } from "@/types/route";

const APP_STATUS: Record<
  AppSidebarStatus,
  { status: NonNullable<RouteItem["status"]>; text?: string }
> = {
  running: { status: "ok" },
  alerting: { status: "warn", text: "告警中" },
  "pending-alert": { status: "warn", text: "告警判定中" },
  "alerts-unavailable": { status: "off", text: "运行中，告警状态未知" },
  deploying: { status: "off" },
  deleting: { status: "off" },
  "not-ready": { status: "bad" },
  failed: { status: "bad" },
  "cleanup-failed": { status: "bad" },
  "pod-error": { status: "bad", text: "Pod 出错" },
  "not-deployed": { status: "off" },
  uninstalled: { status: "off" },
  unknown: { status: "off" },
};

const CLUSTER_PREFIX = /^k8s-/;

export function appRoute(
  app: AppSummary,
  status: AppSidebarStatus = app.status
): RouteItem {
  const indicator = APP_STATUS[status];
  return {
    title: app.name,
    href: `/apps/${app.id}`,
    status: indicator.status,
    statusText: indicator.text ?? appStatusLabel(app),
    note: app.environmentId.replace(CLUSTER_PREFIX, ""),
  };
}
