import { promQueryRange } from "./client";
import { getNodeNameByInstanceIp } from "./node-info";
import { getNodeMetricsRange } from "./range";
import { matrixToNodeSeries } from "./series";
import type { NodeMetricsRange } from "./types";

const NODE_CPU_USAGE_QUERY =
  '1 - avg by (instance)(rate(node_cpu_seconds_total{mode="idle"}[5m]))';

export async function listNodeCpuSeries(range: NodeMetricsRange) {
  const [nodeNameByIp, data] = await Promise.all([
    getNodeNameByInstanceIp(),
    promQueryRange({
      query: NODE_CPU_USAGE_QUERY,
      ...getNodeMetricsRange(range),
    }),
  ]);

  return matrixToNodeSeries(data, nodeNameByIp);
}
