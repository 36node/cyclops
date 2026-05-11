import { promQueryRange } from "./client";
import { getNodeNameByInstanceIp } from "./node-info";
import { getNodeMetricsRange } from "./range";
import { matrixToNodeSeries } from "./series";
import type { NodeMetricsRange } from "./types";

const NODE_MEMORY_USAGE_QUERY =
  "1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes";

export async function listNodeMemorySeries(range: NodeMetricsRange) {
  const [nodeNameByIp, data] = await Promise.all([
    getNodeNameByInstanceIp(),
    promQueryRange({
      query: NODE_MEMORY_USAGE_QUERY,
      ...getNodeMetricsRange(range),
    }),
  ]);

  return matrixToNodeSeries(data, nodeNameByIp);
}
