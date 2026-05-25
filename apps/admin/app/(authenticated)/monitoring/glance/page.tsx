import {
  type AlertSummary,
  type ClusterResourceSummary,
  type ContainerSummary,
  getAlertOverallStatus,
  getAlertSummary,
  getClusterCpuSummary,
  getClusterMemorySummary,
  getContainerOverallStatus,
  getContainerSummary,
  getNodeOverallStatus,
  getNodeSummary,
  getStorageCapacitySummary,
  getStorageClusterStatus,
  type NodeStatusSummary,
  type StorageCapacitySummary,
  type StorageClusterSummary,
} from "@repo/services/cyclops";
import type { Metadata } from "next";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import {
  ClusterCpuCard,
  ClusterMemoryCard,
  StorageCapacityCard,
  StorageClusterCard,
  SummaryCard,
} from "@/features/monitoring/glance";

export const metadata: Metadata = {
  title: "运维管理系统 - 监控 - 概览",
  description: "运维管理系统监控概览页面",
};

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

export default async function MonitoringGlancePage() {
  const [
    alertResult,
    containerResult,
    nodeResult,
    storageClusterResult,
    storageCapacityResult,
    cpuResult,
    memoryResult,
  ] = await Promise.allSettled([
    getAlertSummary(),
    getContainerSummary(),
    getNodeSummary(),
    getStorageClusterStatus(),
    getStorageCapacitySummary(),
    getClusterCpuSummary(),
    getClusterMemorySummary(),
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

      <SummaryCard
        sections={[
          {
            error: errorMessage(alertResult),
            hint: "展示数字为告警类型数",
            metrics: [
              {
                ariaLabel: "查看告警中的告警列表",
                href: "/monitoring/alerts?status=ALERTING",
                label: "告警中",
                tone: alertSummary.alerting > 0 ? "error" : "default",
                value: alertSummary.alerting,
              },
              {
                ariaLabel: "查看判定中的告警列表",
                href: "/monitoring/alerts?status=PENDING",
                label: "判定中",
                tone: alertSummary.pending > 0 ? "warning" : "default",
                value: alertSummary.pending,
              },
              {
                ariaLabel: "查看正常状态的告警列表",
                href: "/monitoring/alerts?status=NORMAL",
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
                href: "/monitoring/nodes?status=RUNNING",
                label: "运行中",
                value: nodeSummary.running,
              },
              {
                ariaLabel: "查看未就绪的节点列表",
                href: "/monitoring/nodes?status=NOT_READY",
                label: "未就绪",
                tone: nodeSummary.notReady > 0 ? "error" : "default",
                value: nodeSummary.notReady,
              },
              {
                ariaLabel: "查看未知状态的节点列表",
                href: "/monitoring/nodes?status=UNKNOWN",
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
        <StorageClusterCard
          error={errorMessage(storageClusterResult)}
          status={storageClusterSummary.status}
        />
        <StorageCapacityCard
          error={errorMessage(storageCapacityResult)}
          summary={storageCapacitySummary}
        />
        <ClusterCpuCard error={errorMessage(cpuResult)} summary={cpuSummary} />
        <ClusterMemoryCard
          error={errorMessage(memoryResult)}
          summary={memorySummary}
        />
      </div>
    </div>
  );
}
