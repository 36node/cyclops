import { promQueryRange } from "./client";
import { getNodeNameByInstanceIp } from "./node-info";
import { getNodeMetricsRange } from "./range";
import type { ClusterScope } from "./scope";
import { matrixToNodeSeries } from "./series";
import type { NodeMetricsRange } from "./types";

const NODE_CPU_USAGE_QUERY =
  '1 - avg by (instance)(rate(node_cpu_seconds_total{mode="idle"}[5m]))';

export async function listNodeCpuSeries(
  range: NodeMetricsRange,
  cluster?: ClusterScope
) {
  const [nodeNameByIp, data] = await Promise.all([
    getNodeNameByInstanceIp(cluster),
    promQueryRange({
      cluster,
      query: NODE_CPU_USAGE_QUERY,
      ...getNodeMetricsRange(range),
    }),
  ]);

  return matrixToNodeSeries(data, nodeNameByIp);
}
