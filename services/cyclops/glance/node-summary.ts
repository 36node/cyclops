import type { ClusterScope } from "@repo/prometheus";

import { listNodes } from "../node";
import type { NodeStatusSummary } from "./types";

export async function getNodeSummary(
  cluster?: ClusterScope
): Promise<NodeStatusSummary> {
  const nodes = await listNodes(cluster);
  return nodes.reduce<NodeStatusSummary>(
    (summary, node) => {
      if (node.status === "RUNNING") {
        summary.running += 1;
      } else if (node.status === "NOT_READY") {
        summary.notReady += 1;
      } else {
        summary.unknown += 1;
      }
      return summary;
    },
    { notReady: 0, running: 0, unknown: 0 }
  );
}
