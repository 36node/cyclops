import { listNodes as listKubernetesNodes } from "../../kubernetes";
import { applyNodeTestHarness } from "./test-harness";
import type { Node } from "./types";

export async function listNodes(): Promise<Node[]> {
  const nodes = await listKubernetesNodes();
  return applyNodeTestHarness(nodes);
}
