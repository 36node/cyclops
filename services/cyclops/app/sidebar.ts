import { env } from "@repo/config";

import type { AppStatus, AppSummary, Workload } from "../../deploy";
import type { AlertInstance } from "../alert";

type App = Pick<
  AppSummary,
  | "id"
  | "environmentId"
  | "namespace"
  | "release"
  | "status"
  | "live"
  | "deletionError"
  | "deleting"
>;

type AppAlert = Pick<
  AlertInstance,
  "cluster" | "namespace" | "workload" | "status" | "severity"
>;

export type AppSidebarStatus =
  | AppStatus
  | "pod-error"
  | "alerting"
  | "pending-alert"
  | "alerts-unavailable"
  | "deleting"
  | "cleanup-failed";

const BROKEN = /(error|failed|backoff|oomkilled|evicted|errimagepull)/i;

function hasFailedPod(workload: Workload) {
  // 定时任务会保留历史 Pod，和应用详情一样只看最近一次执行。
  if (workload.kind === "CronJob") {
    if (workload.suspended) {
      return false;
    }
    const latest = [...workload.instances].sort((a, b) =>
      (b.startedAt ?? "").localeCompare(a.startedAt ?? "")
    )[0];
    return !!latest && BROKEN.test(latest.status);
  }
  return workload.instances.some((instance) => BROKEN.test(instance.status));
}

/** 快照能确认归属时优先按实际实例名匹配，否则按最长 release 前缀匹配。 */
function appOwners(apps: App[]) {
  const owners = new Map<string, string>();
  for (const app of apps) {
    const scope = `${app.environmentId}/${app.namespace}/`;
    owners.set(scope + app.release, app.id);
  }
  for (const app of apps) {
    const scope = `${app.environmentId}/${app.namespace}/`;
    for (const workload of app.live?.workloads ?? []) {
      owners.set(scope + workload.name, app.id);
      for (const pod of workload.instances) {
        owners.set(scope + pod.name, app.id);
      }
    }
  }
  return owners;
}

function alertOwner(
  owners: Map<string, string>,
  alert: AppAlert,
  localId?: string
) {
  const cluster = alert.cluster ?? localId;
  if (!(cluster && alert.namespace && alert.workload)) {
    return;
  }
  const scope = `${cluster}/${alert.namespace}/`;
  let release = alert.workload;
  while (release) {
    const owner = owners.get(scope + release);
    if (owner) {
      return owner;
    }
    const lastDash = release.lastIndexOf("-");
    if (lastDash < 0) {
      return;
    }
    release = release.slice(0, lastDash);
  }
}

function sidebarStatus(
  app: App,
  alert: AppAlert["status"] | undefined,
  alertsAvailable: boolean
): AppSidebarStatus {
  if (app.deleting) {
    return app.deletionError ? "cleanup-failed" : "deleting";
  }
  if (app.status === "failed") {
    return "failed";
  }
  if (app.live?.workloads.some(hasFailedPod)) {
    return "pod-error";
  }
  if (app.status === "not-ready") {
    return "not-ready";
  }
  if (alert) {
    return alert === "ALERTING" ? "alerting" : "pending-alert";
  }
  if (!alertsAvailable && app.status === "running") {
    return "alerts-unavailable";
  }
  return app.status;
}

/** 只汇总用户可见的应用。告警原始标签和其他命名空间的信息不发到客户端。 */
export function getAppSidebarStatuses(
  apps: App[],
  alerts: AppAlert[] | null,
  localId = env.CYCLOPS_LOCAL_CLUSTER_ID
): Map<string, AppSidebarStatus> {
  const owners = appOwners(apps);
  const active = new Map<string, AppAlert["status"]>();
  for (const alert of alerts ?? []) {
    if (alert.status === "NORMAL" || alert.severity === "none") {
      continue;
    }
    const id = alertOwner(owners, alert, localId);
    if (id && active.get(id) !== "ALERTING") {
      active.set(id, alert.status);
    }
  }
  return new Map(
    apps.map((app) => [
      app.id,
      sidebarStatus(app, active.get(app.id), alerts !== null),
    ])
  );
}
