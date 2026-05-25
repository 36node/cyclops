import {
  listNodeMetrics,
  listNodes,
  type NodeMetricsRange,
  type NodeStatus,
} from "@repo/services/cyclops";
import type { Metadata } from "next";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import {
  type MonitoringNode,
  NodeMetricsCard,
  NodesTable,
} from "@/features/monitoring/nodes";

export const metadata: Metadata = {
  title: "运维管理系统 - 监控 - 节点",
  description: "运维管理系统监控节点页面",
};

export const dynamic = "force-dynamic";
export const revalidate = 0;

type MonitoringNodesPageProps = {
  searchParams?: Promise<{
    cpuRange?: string | string[];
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

function serializeNode(node: Awaited<ReturnType<typeof listNodes>>[number]) {
  return {
    ...node,
    lastBootAt: node.lastBootAt?.toISOString() ?? null,
  } satisfies MonitoringNode;
}

export default async function MonitoringNodesPage({
  searchParams,
}: MonitoringNodesPageProps) {
  const params = await searchParams;
  const cpuRange = normalizeRange(params?.cpuRange);
  const memRange = normalizeRange(params?.memRange);
  const defaultStatus = normalizeStatus(params?.status);
  const [nodesResult, cpuResult, memoryResult] = await Promise.allSettled([
    listNodes(),
    listNodeMetrics("cpu", cpuRange),
    listNodeMetrics("memory", memRange),
  ]);

  const nodes =
    nodesResult.status === "fulfilled"
      ? nodesResult.value.map(serializeNode)
      : [];
  const cpuSeries = cpuResult.status === "fulfilled" ? cpuResult.value : [];
  const memorySeries =
    memoryResult.status === "fulfilled" ? memoryResult.value : [];

  return (
    <div className="space-y-6">
      <AutoRefresh intervalMs={env.NODE_MONITORING_REFRESH_MS} />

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
