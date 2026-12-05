import {
  type AlertInstance,
  getClusterOverview,
  listAlertInstances,
  listAlertRules,
  type MonitoringCluster,
} from "@repo/services/cyclops";
import { listClusterApps, listEnvironments } from "@repo/services/deploy";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { PAGE_TITLE, PAGE_WIDE } from "@/components/design/styles";
import { RegisterClusterButton } from "@/features/clusters";
import {
  firstError,
  getClusterStorage,
  settled,
} from "@/features/clusters/data";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { requireViewer } from "@/lib/viewer";
import { ClusterCard, type ClusterCardData } from "./components/cluster-card";
import { CurrentAlerts } from "./components/current-alerts";

export const metadata: Metadata = { title: "运维管理系统 - 集群监控" };

export const dynamic = "force-dynamic";

/** 「2 个集群，agent 全部在线，1 条告警中」 */
function summarize(
  rows: ClusterCardData[],
  listedAlerting: number | null
): string {
  const agents = rows.filter((row) => row.overview.cluster.online !== null);
  const offline = agents.filter((row) => !row.overview.cluster.online).length;
  // 标题按下面「当前警报」列出来的条数说，避免和表格对不上
  const alerting =
    listedAlerting ??
    rows.reduce((total, row) => total + row.overview.alerts.alerting, 0);
  const parts = [`${rows.length} 个集群`];
  if (agents.length > 0) {
    parts.push(offline > 0 ? `${offline} 个 agent 离线` : "agent 全部在线");
  }
  parts.push(alerting > 0 ? `${alerting} 条告警中` : "没有告警");
  return parts.join("，");
}

/** 把卡片上的告警中、判定中换成这个集群的告警实例数；不带 cluster 标签的算 Prometheus 所在的集群的 */
function withInstanceCounts(
  row: ClusterCardData,
  instances: AlertInstance[],
  localClusterId: string | undefined
): ClusterCardData {
  const own = instances.filter(
    (alert) => (alert.cluster ?? localClusterId) === row.overview.cluster.id
  );
  return {
    ...row,
    overview: {
      ...row.overview,
      alerts: {
        ...row.overview.alerts,
        alerting: own.filter((alert) => alert.status === "ALERTING").length,
        pending: own.filter((alert) => alert.status === "PENDING").length,
      },
    },
  };
}

export default async function ClustersPage() {
  const viewer = await requireViewer();
  if (!viewer.isOps) {
    notFound();
  }
  const [environments, view] = await Promise.all([
    listEnvironments(),
    loadMonitoringView(),
  ]);
  const active = environments.filter((item) => !item.revoked);
  const scopes: MonitoringCluster[] =
    view.mode === "single"
      ? active.map((item) => ({
          id: item.id,
          local: false,
          online: item.online,
        }))
      : view.clusters;
  const [rows, alertResults] = await Promise.all([
    Promise.all(
      scopes.map(
        async (cluster): Promise<ClusterCardData> => ({
          overview: await getClusterOverview(cluster),
          apps: (await listClusterApps(viewer, cluster.id)).length,
          environment: active.find((item) => item.id === cluster.id),
          storage: await getClusterStorage(cluster),
        })
      )
    ),
    Promise.allSettled([listAlertInstances(), listAlertRules()] as const),
  ]);
  const [allInstances, rules] = alertResults;
  const localClusterId = scopes.find((cluster) => cluster.local)?.id;
  // 只算列出来的这些集群的告警。Prometheus 所在的集群没有登记时，
  // 它自己的告警（没有 cluster 标签）不属于这里的任何一个集群
  const listed = new Set(scopes.map((cluster) => cluster.id));
  const instances: typeof allInstances =
    allInstances.status === "fulfilled" && view.mode !== "single"
      ? {
          status: "fulfilled",
          value: allInstances.value.filter((alert) =>
            listed.has(alert.cluster ?? localClusterId ?? "")
          ),
        }
      : allInstances;
  const listedAlerting =
    instances.status === "fulfilled"
      ? instances.value.filter((alert) => alert.status === "ALERTING").length
      : null;
  // 卡片上的告警数和下面的表用同一份数据（告警实例），不用规则数：
  // 一条规则可以同时在多个对象上告警，两种算法的数字对不上
  const cards =
    instances.status === "fulfilled"
      ? rows.map((row) =>
          withInstanceCounts(row, instances.value, localClusterId)
        )
      : rows;

  return (
    <div className={PAGE_WIDE}>
      <AutoRefresh intervalMs={30_000} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={PAGE_TITLE}>集群监控</h1>
          <p className="mt-1 text-muted-foreground text-sm">
            {summarize(rows, listedAlerting)}
          </p>
        </div>
        <RegisterClusterButton />
      </div>
      <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] gap-4">
        {cards.map((row) => (
          <ClusterCard key={row.overview.cluster.id} {...row} />
        ))}
      </div>
      {rows.length === 0 && (
        <div className="mt-5 rounded-[10px] border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
          还没有接入集群。
        </div>
      )}
      <CurrentAlerts
        alerts={settled(instances, []).filter(
          (alert) => alert.status !== "NORMAL"
        )}
        error={firstError(alertResults)}
        localClusterId={localClusterId}
        ruleCount={rules.status === "fulfilled" ? rules.value.length : null}
      />
    </div>
  );
}
