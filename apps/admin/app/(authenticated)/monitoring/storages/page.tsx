import {
  listStorageCapacitySeries,
  listStorageNodes,
  type NodeMetricsRange,
} from "@repo/services/cyclops";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import {
  StorageMetricsCard,
  StoragesTable,
} from "@/features/monitoring/storages";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 监控 - 存储",
  description: "运维管理系统监控存储页面",
});

export const dynamic = "force-dynamic";
export const revalidate = 0;

type MonitoringStoragesPageProps = {
  searchParams?: Promise<{
    env?: string | string[];
    range?: string | string[];
  }>;
};

const validRanges = new Set<NodeMetricsRange>(["24h", "7d", "30d"]);

function normalizeRange(
  value: string | string[] | undefined
): NodeMetricsRange {
  const range = Array.isArray(value) ? value[0] : value;
  return validRanges.has(range as NodeMetricsRange)
    ? (range as NodeMetricsRange)
    : "24h";
}

function errorMessage(result: PromiseSettledResult<unknown>) {
  if (result.status === "fulfilled") {
    return;
  }
  return result.reason instanceof Error
    ? result.reason.message
    : "数据加载失败";
}

export default async function MonitoringStoragesPage({
  searchParams,
}: MonitoringStoragesPageProps) {
  // layout 和 page 并行渲染：只在 layout 里拦，page 查到的数据仍会进响应
  await requireAdminPage();
  const params = await searchParams;
  const range = normalizeRange(params?.range);
  const view = await loadMonitoringView(params?.env);
  // 存储（Ceph）只有管理集群有，经网关上报的集群不采集
  if (view.mode === "cluster" && !view.cluster.local) {
    return (
      <div className="rounded-md border bg-muted/40 px-4 py-6 text-muted-foreground text-sm">
        集群 <span className="font-mono">{view.cluster.id}</span>{" "}
        没有存储数据：这个集群没有采集存储集群（Ceph）的指标。
      </div>
    );
  }
  const [nodesResult, seriesResult] = await Promise.allSettled([
    listStorageNodes(),
    listStorageCapacitySeries(range),
  ]);

  const nodes = nodesResult.status === "fulfilled" ? nodesResult.value : [];
  const series = seriesResult.status === "fulfilled" ? seriesResult.value : [];

  return (
    <div className="space-y-6">
      <AutoRefresh intervalMs={env.STORAGE_MONITORING_REFRESH_MS} />

      <StorageMetricsCard
        error={errorMessage(seriesResult)}
        range={range}
        rangeParam="range"
        series={series}
        title="存储容量使用率趋势"
      />

      <section className="space-y-4">
        <h2 className="font-semibold text-foreground text-xl tracking-tight">
          存储节点
        </h2>

        {nodesResult.status === "rejected" && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-destructive text-sm">
            存储节点列表加载失败：{errorMessage(nodesResult)}
          </div>
        )}

        <StoragesTable nodes={nodes} />
      </section>
    </div>
  );
}
