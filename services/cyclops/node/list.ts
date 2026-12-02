import { listNodes as listKubernetesNodes } from "@repo/kubernetes";
import type { ClusterScope } from "@repo/prometheus";

import { applyNodeTestHarness } from "./test-harness";
import type { Node } from "./types";

export async function listNodes(cluster?: ClusterScope): Promise<Node[]> {
  const nodes = await listKubernetesNodes(cluster);
  return applyNodeTestHarness(nodes);
}
