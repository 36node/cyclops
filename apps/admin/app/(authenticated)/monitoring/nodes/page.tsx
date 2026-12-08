import {
  type ClusterScope,
  listNodeMetrics,
  listNodes,
  type NodeMetricSeries,
  type NodeMetricsRange,
  type NodeStatus,
} from "@repo/services/cyclops";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import { ClusterNote } from "@/features/monitoring/clusters";
import {
  type MonitoringNode,
  NodeMetricsCard,
  NodesTable,
} from "@/features/monitoring/nodes";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 监控 - 节点",
  description: "运维管理系统监控节点页面",
});

export const dynamic = "force-dynamic";
export const revalidate = 0;

type MonitoringNodesPageProps = {
  searchParams?: Promise<{
    cpuRange?: string | string[];
    env?: string | string[];
    memRange?: string | string[];
    status?: string | string[];
  }>;
};

const validRanges = new Set<NodeMetricsRange>(["24h", "7d", "30d"]);
const validStatuses = new Set<NodeStatus>(["RUNNING", "NOT_READY", "UNKNOWN"]);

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

function normalizeStatus(value: string | string[] | undefined) {
  const values = Array.isArray(value) ? value : [];
  if (typeof value === "string") {
    values.push(value);
  }
  return values.filter((status): status is NodeStatus =>
    validStatuses.has(status as NodeStatus)
  );
}

function serializeNode(
  node: Awaited<ReturnType<typeof listNodes>>[number],
  cluster?: string
) {
  return {
    ...node,
    ...(cluster && { cluster }),
    lastBootAt: node.lastBootAt?.toISOString() ?? null,
  } satisfies MonitoringNode;
}

/**
 * 要查哪些集群。只有一个集群时不加条件（undefined）；
 * 多个集群又没有选时每个集群各查一次，结果并排显示，不把它们混进一条查询里。
 */
function scopesOf(
  view: Awaited<ReturnType<typeof loadMonitoringView>>
): (ClusterScope | undefined)[] {
  if (view.mode === "single") {
    return [undefined];
  }
  return view.mode === "cluster" ? [view.cluster] : view.clusters;
}

async function listAllNodes(scopes: (ClusterScope | undefined)[]) {
  const lists = await Promise.all(
    scopes.map(async (scope) =>
      (await listNodes(scope)).map((node) =>
        serializeNode(node, scopes.length > 1 ? scope?.id : undefined)
      )
    )
  );
  return lists.flat();
}

async function listAllMetrics(
  kind: "cpu" | "memory",
  range: NodeMetricsRange,
  scopes: (ClusterScope | undefined)[]
): Promise<NodeMetricSeries[]> {
  const lists = await Promise.all(
    scopes.map(async (scope) => {
      const series = await listNodeMetrics(kind, range, scope);
      // 不同集群可能有同名的节点，曲线的名字带上集群
      return scopes.length > 1 && scope
        ? series.map((item) => ({
            ...item,
            label: `${scope.id}/${item.label}`,
          }))
        : series;
    })
  );
  return lists.flat();
}

export default async function MonitoringNodesPage({
  searchParams,
}: MonitoringNodesPageProps) {
  // layout 和 page 并行渲染：只在 layout 里拦，page 查到的数据仍会进响应
  await requireAdminPage();
  const params = await searchParams;
  const cpuRange = normalizeRange(params?.cpuRange);
  const memRange = normalizeRange(params?.memRange);
  const defaultStatus = normalizeStatus(params?.status);
  const view = await loadMonitoringView(params?.env);
  const scopes = scopesOf(view);
  const [nodesResult, cpuResult, memoryResult] = await Promise.allSettled([
    listAllNodes(scopes),
    listAllMetrics("cpu", cpuRange, scopes),
    listAllMetrics("memory", memRange, scopes),
  ]);

  const nodes = nodesResult.status === "fulfilled" ? nodesResult.value : [];
  const cpuSeries = cpuResult.status === "fulfilled" ? cpuResult.value : [];
  const memorySeries =
    memoryResult.status === "fulfilled" ? memoryResult.value : [];

  return (
    <div className="space-y-6">
      <AutoRefresh intervalMs={env.NODE_MONITORING_REFRESH_MS} />
      <ClusterNote view={view}>
        这个集群只上报机器指标，没有 K8s
        对象的状态。节点按上报指标的机器列出，就绪状态显示为未知，年龄没有数据。
      </ClusterNote>

      <div className="grid gap-6 xl:grid-cols-2">
        <NodeMetricsCard
          error={errorMessage(cpuResult)}
          range={cpuRange}
          rangeParam="cpuRange"
          series={cpuSeries}
          title="CPU使用率趋势"
        />
        <NodeMetricsCard
          error={errorMessage(memoryResult)}
          range={memRange}
          rangeParam="memRange"
          series={memorySeries}
          title="内存使用率趋势"
        />
      </div>

      <section className="space-y-4">
        <h2 className="font-semibold text-foreground text-xl tracking-tight">
          节点信息
        </h2>

        {nodesResult.status === "rejected" && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-destructive text-sm">
            节点列表加载失败：{errorMessage(nodesResult)}
          </div>
        )}

        <NodesTable
          defaultStatus={defaultStatus}
          key={defaultStatus.join(",") || "all"}
          nodes={nodes}
        />
      </section>
    </div>
  );
}
