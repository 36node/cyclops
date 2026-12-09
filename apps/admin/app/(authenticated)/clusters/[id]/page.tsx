import type { MonitoringCluster } from "@repo/services/cyclops";
import {
  type EnvironmentSummary,
  listAppTokens,
  listClusterApps,
  listClusterNamespaces,
  listClusterPatterns,
  listEnvironments,
  type Viewer,
} from "@repo/services/deploy";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { PAGE_TITLE, PAGE_WIDE } from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { relativeTime } from "@/features/clusters";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";
import { AccessTab } from "./components/access-tab";
import { AlertsTab, parseAlertStatus } from "./components/alerts-tab";
import { AppsTab } from "./components/apps-tab";
import { NodesTab } from "./components/nodes-tab";
import { OverviewTab } from "./components/overview-tab";
import { StorageTab } from "./components/storage-tab";
import { TabBar } from "./components/tab-bar";
import { NamespacesPanel } from "./namespaces-panel";
import { type ClusterTab, parseTab } from "./tabs";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 集群",
});

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{
    tab?: string | string[];
    status?: string | string[];
  }>;
};

/** agent 的部署方式对应的集群类型。目前只有 helm，装在 Kubernetes 集群里 */
const CLUSTER_KIND: Record<EnvironmentSummary["type"], string> = {
  helm: "Kubernetes",
};

type TabContentProps = {
  tab: ClusterTab;
  viewer: Viewer;
  environment: EnvironmentSummary;
  environments: EnvironmentSummary[];
  scope: MonitoringCluster;
  gateway: boolean;
  status: string | string[] | undefined;
};

/** 只加载并渲染当前 tab 的内容 */
async function TabContent({
  tab,
  viewer,
  environment,
  environments,
  scope,
  gateway,
  status,
}: TabContentProps) {
  const id = environment.id;
  switch (tab) {
    case "nodes":
      return <NodesTab scope={scope} />;
    case "storage":
      return <StorageTab gateway={gateway} scope={scope} />;
    case "alerts":
      return <AlertsTab scope={scope} status={parseAlertStatus(status)} />;
    case "apps":
      return <AppsTab apps={await listClusterApps(viewer, id)} />;
    case "ns":
      return (
        <NamespacesPanel
          environmentId={id}
          namespaces={await listClusterNamespaces(viewer, id)}
          patterns={await listClusterPatterns(viewer, id)}
        />
      );
    case "access":
      return (
        <AccessTab
          appTokens={(await listAppTokens()).filter((token) =>
            token.clusters.includes(id)
          )}
          clusterIds={environments
            .filter((item) => !item.revoked)
            .map((item) => item.id)}
          environment={environment}
        />
      );
    default:
      return (
        <OverviewTab
          apps={await listClusterApps(viewer, id)}
          gateway={gateway}
          scope={scope}
        />
      );
  }
}

export default async function ClusterPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const query = await searchParams;
  const viewer = await requireAdminPage();
  const environments = await listEnvironments();
  const environment = environments.find((item) => item.id === id);
  if (!environment) {
    notFound();
  }
  const view = await loadMonitoringView(id);
  const scope: MonitoringCluster =
    view.mode === "cluster"
      ? view.cluster
      : { id, local: false, online: environment.online };
  // 和监控页面的判断一致：选中了一个不是管理集群的集群，才是经网关上报的
  const gateway = view.mode === "cluster" && !view.cluster.local;
  const tab = parseTab(query?.tab);

  return (
    <div className={PAGE_WIDE}>
      <AutoRefresh intervalMs={15_000} />
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className={`font-mono ${PAGE_TITLE}`}>{id}</h1>
        <Tag tone={environment.online ? "ok" : "bad"}>
          {environment.online ? "agent 在线" : "agent 离线"}
        </Tag>
      </div>
      <p className="mt-1.5 text-[13px] text-muted-foreground">
        {CLUSTER_KIND[environment.type]} · agent{" "}
        {environment.agentVersion ?? "—"} · 最后心跳{" "}
        {relativeTime(environment.lastSeenAt)}
      </p>
      <TabBar clusterId={id} current={tab} />
      <div className="mt-[18px]">
        <TabContent
          environment={environment}
          environments={environments}
          gateway={gateway}
          scope={scope}
          status={query?.status}
          tab={tab}
          viewer={viewer}
        />
      </div>
    </div>
  );
}
