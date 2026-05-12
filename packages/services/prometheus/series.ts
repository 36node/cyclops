import { getNodeNameFromInstance } from "./node-info";
import type {
  NodeMetricSeries,
  PrometheusMatrixResult,
  PrometheusQueryResult,
} from "./types";

function clampUsage(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function matrixToNodeSeries(
  data: PrometheusQueryResult,
  nodeNameByIp: Map<string, string>
): NodeMetricSeries[] {
  if (data.resultType !== "matrix") {
    return [];
  }

  return data.result
    .map((result: PrometheusMatrixResult) => ({
      label: getNodeNameFromInstance(result.metric.instance, nodeNameByIp),
      points: result.values.map(([timestamp, value]) => ({
        t: timestamp * 1000,
        v: clampUsage(Number(value)),
      })),
    }))
    .filter((series) => series.label && series.points.length > 0)
    .sort((left, right) => left.label.localeCompare(right.label));
}
