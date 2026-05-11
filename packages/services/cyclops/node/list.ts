import { listNodes as listKubernetesNodes } from "../../kubernetes";
import { applyTestHarness } from "./test-harness";
import type { Node } from "./types";

export async function listNodes(): Promise<Node[]> {
  const nodes = await listKubernetesNodes();
  return applyTestHarness(nodes);
}
