import { listCephStorageNodes } from "@repo/ceph";

import { applyStorageTestHarness } from "./test-harness";
import type { StorageNode } from "./types";

export async function listStorageNodes(): Promise<StorageNode[]> {
  const nodes = await listCephStorageNodes();
  return applyStorageTestHarness(nodes);
}
