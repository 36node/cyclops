import {
  type AlertSummary,
  type ClusterResourceSummary,
  type ClusterScope,
  type ContainerSummary,
  getAlertOverallStatus,
  getAlertSummary,
  getClusterCpuSummary,
  getClusterMemorySummary,
  getClusterOverview,
  getContainerOverallStatus,
  getContainerSummary,
  getNodeOverallStatus,
  getNodeSummary,
  getStorageCapacitySummary,
  getStorageClusterStatus,
  type MonitoringView,
  type NodeStatusSummary,
  type StorageCapacitySummary,
  type StorageClusterSummary,
} from "@repo/services/cyclops";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import {
  ClusterNote,
  ClusterOverviewCard,
} from "@/features/monitoring/clusters";
import {
  ClusterCpuCard,
  ClusterMemoryCard,
  StorageCapacityCard,
  StorageClusterCard,
  SummaryCard,
} from "@/features/monitoring/glance";
import { loadMonitoringView, withCluster } from "@/lib/monitoring-view";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 监控 - 概览",
  description: "运维管理系统监控概览页面",
});

export const dynamic = "force-dynamic";
export const revalidate = 0;

const defaultAlertSummary: AlertSummary = {
  alerting: 0,
  normal: 0,
  pending: 0,
};

const defaultContainerSummary: ContainerSummary = {
  failed: 0,
  running: 0,
  succeeded: 0,
};

const defaultNodeSummary: NodeStatusSummary = {
  notReady: 0,
  running: 0,
  unknown: 0,
};

const defaultStorageClusterSummary: StorageClusterSummary = {
  status: null,
};

const defaultStorageCapacitySummary: StorageCapacitySummary = {
  availBytes: 0,
  capacityBytes: 0,
  usedBytes: 0,
};

const defaultResourceSummary: ClusterResourceSummary = {
  allocatable: 0,
  capacity: 0,
  limits: 0,
  requests: 0,
  usage: 0,
};

function valueOr<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === "fulfilled" ? result.value : fallback;
}

function errorMessage(result: PromiseSettledResult<unknown>) {
  if (result.status === "fulfilled") {
    return;
  }
  return result.reason instanceof Error
    ? result.reason.message
    : "数据加载失败";
}

type MonitoringGlancePageProps = {
  searchParams?: Promise<{ env?: string | string[] }>;
};

export default async function MonitoringGlancePage({
  searchParams,
}: MonitoringGlancePageProps) {
  // layout 和 page 并行渲染：只在 layout 里拦，page 查到的数据仍会进响应
  await requireAdminPage();
  const view = await loadMonitoringView((await searchParams)?.env);
  if (view.mode === "all") {
    return <AllClusters view={view} />;
  }
  return (
    <ClusterGlance
      cluster={view.mode === "cluster" ? view.cluster : undefined}
      view={view}
    />
  );
}

/** 多个集群、没有选：每个集群一张卡片。存储（Ceph）只有管理集群有，照常显示 */
async function AllClusters({
  view,
}: {
  view: Extract<MonitoringView, { mode: "all" }>;
}) {
  const [overviews, storageClusterResult, storageCapacityResult] =
    await Promise.all([
      Promise.all(view.clusters.map(getClusterOverview)),
      ...(await Promise.allSettled([
        getStorageClusterStatus(),
        getStorageCapacitySummary(),
      ])),
    ] as const);

  return (
    <div className="space-y-6">
      <AutoRefresh intervalMs={env.GLANCE_REFRESH_MS} />
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {overviews.map((overview) => (
          <ClusterOverviewCard key={overview.cluster.id} overview={overview} />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <StorageClusterCard
          error={errorMessage(storageClusterResult)}
          status={
            valueOr(storageClusterResult, defaultStorageClusterSummary).status
          }
        />
        <StorageCapacityCard
          error={errorMessage(storageCapacityResult)}
          summary={valueOr(
            storageCapacityResult,
            defaultStorageCapacitySummary
          )}
        />
      </div>
    </div>
  );
}

/** 一个集群的概览。cluster 为空时不加集群条件（只有一个集群） */
async function ClusterGlance({
  cluster,
  view,
}: {
  cluster: ClusterScope | undefined;
  view: MonitoringView;
}) {
  // 存储（Ceph）只有管理集群有
  const showStorage = !cluster || cluster.local;
  const [
    alertResult,
    containerResult,
    nodeResult,
    storageClusterResult,
    storageCapacityResult,
    cpuResult,
    memoryResult,
  ] = await Promise.allSettled([
    getAlertSummary(cluster),
    getContainerSummary(cluster),
    getNodeSummary(cluster),
    showStorage ? getStorageClusterStatus() : defaultStorageClusterSummary,
    showStorage ? getStorageCapacitySummary() : defaultStorageCapacitySummary,
    getClusterCpuSummary(cluster),
    getClusterMemorySummary(cluster),
  ]);

  const alertSummary = valueOr(alertResult, defaultAlertSummary);
  const containerSummary = valueOr(containerResult, defaultContainerSummary);
  const nodeSummary = valueOr(nodeResult, defaultNodeSummary);
  const storageClusterSummary = valueOr(
    storageClusterResult,
    defaultStorageClusterSummary
  );
  const storageCapacitySummary = valueOr(
    storageCapacityResult,
    defaultStorageCapacitySummary
  );
  const cpuSummary = valueOr(cpuResult, defaultResourceSummary);
  const memorySummary = valueOr(memoryResult, defaultResourceSummary);

  return (
    <div className="space-y-6">
      <AutoRefresh intervalMs={env.GLANCE_REFRESH_MS} />
      <ClusterNote view={view}>
        这个集群只上报机器指标和容器指标，没有 K8s
        对象的状态。容器状态、节点的就绪状态、Requests / Limits / Allocatable
        和存储没有数据。
      </ClusterNote>

      <SummaryCard
        sections={[
          {
            error: errorMessage(alertResult),
            hint: "展示数字为告警类型数",
            metrics: [
              {
                ariaLabel: "查看告警中的告警列表",
                href: withCluster("/monitoring/alerts?status=ALERTING", view),
                label: "告警中",
                tone: alertSummary.alerting > 0 ? "error" : "default",
                value: alertSummary.alerting,
              },
              {
                ariaLabel: "查看判定中的告警列表",
                href: withCluster("/monitoring/alerts?status=PENDING", view),
                label: "判定中",
                tone: alertSummary.pending > 0 ? "warning" : "default",
                value: alertSummary.pending,
              },
              {
                ariaLabel: "查看正常状态的告警列表",
                href: withCluster("/monitoring/alerts?status=NORMAL", view),
                label: "正常",
                value: alertSummary.normal,
              },
            ],
            status: getAlertOverallStatus(alertSummary),
            title: "警报信息",
          },
          {
            error: errorMessage(containerResult),
            metrics: [
              {
                label: "失败",
                tone: containerSummary.failed > 0 ? "error" : "default",
                value: containerSummary.failed,
              },
              { label: "运行中", value: containerSummary.running },
              { label: "运行成功", value: containerSummary.succeeded },
            ],
            status: getContainerOverallStatus(containerSummary),
            title: "容器状态",
          },
          {
            error: errorMessage(nodeResult),
            metrics: [
              {
                ariaLabel: "查看运行中的节点列表",
                href: withCluster("/monitoring/nodes?status=RUNNING", view),
                label: "运行中",
                value: nodeSummary.running,
              },
              {
                ariaLabel: "查看未就绪的节点列表",
                href: withCluster("/monitoring/nodes?status=NOT_READY", view),
                label: "未就绪",
                tone: nodeSummary.notReady > 0 ? "error" : "default",
                value: nodeSummary.notReady,
              },
              {
                ariaLabel: "查看未知状态的节点列表",
                href: withCluster("/monitoring/nodes?status=UNKNOWN", view),
                label: "未知",
                tone: nodeSummary.unknown > 0 ? "warning" : "default",
                value: nodeSummary.unknown,
              },
            ],
            status: getNodeOverallStatus(nodeSummary),
            title: "节点状态",
          },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-2">
        {showStorage && (
          <>
            <StorageClusterCard
              error={errorMessage(storageClusterResult)}
              status={storageClusterSummary.status}
            />
            <StorageCapacityCard
              error={errorMessage(storageCapacityResult)}
              summary={storageCapacitySummary}
            />
          </>
        )}
        <ClusterCpuCard error={errorMessage(cpuResult)} summary={cpuSummary} />
        <ClusterMemoryCard
          error={errorMessage(memoryResult)}
          summary={memorySummary}
        />
      </div>
    </div>
  );
}
