import { promQueryRange } from "../../prometheus";
import { getNodeMetricsRange } from "../../prometheus/range";
import type {
  NodeMetricSeries,
  NodeMetricsRange,
  PrometheusQueryResult,
} from "../../prometheus/types";

// rook-ceph 同一个 OSD 容量指标会被 mgr 和 ceph-exporter 各抓一次；这里只取
// mgr 的权威序列，避免 sum by (hostname) 时容量翻倍。
// 比率查询里分子分母重复源会相消，加这个过滤主要是减少无谓计算并对齐 list 查询。
const CEPH_STORAGE_CAPACITY_USAGE_QUERY = `
sum by (hostname) (
  ceph_osd_stat_bytes_used{job="rook-ceph-mgr"}
    * on (ceph_daemon) group_left(hostname)
      ceph_osd_metadata
)
/
sum by (hostname) (
  ceph_osd_stat_bytes{job="rook-ceph-mgr"}
    * on (ceph_daemon) group_left(hostname)
      ceph_osd_metadata
)
`.trim();

function clampUsage(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function matrixToStorageSeries(
  data: PrometheusQueryResult
): NodeMetricSeries[] {
  if (data.resultType !== "matrix") {
    return [];
  }

  return data.result
    .map((result) => ({
      label: result.metric.hostname ?? "",
      points: result.values.map(([timestamp, value]) => ({
        t: timestamp * 1000,
        v: clampUsage(Number(value)),
      })),
    }))
    .filter((series) => series.label && series.points.length > 0)
    .sort((left, right) => left.label.localeCompare(right.label));
}

export async function listCephStorageCapacitySeries(
  range: NodeMetricsRange
): Promise<NodeMetricSeries[]> {
  const data = await promQueryRange({
    query: CEPH_STORAGE_CAPACITY_USAGE_QUERY,
    ...getNodeMetricsRange(range),
  });

  return matrixToStorageSeries(data);
}
