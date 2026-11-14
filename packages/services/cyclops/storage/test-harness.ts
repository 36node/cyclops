import { env } from "@repo/config";
import { getRedisClient } from "@repo/redis";
import z from "zod";

import type {
  StorageNode,
  StorageNodeStatus,
  TestHarnessStorageNodeInput,
} from "./types";

const REDIS_KEY = "cyclops:test-harness:storage-nodes";

const storageNodeStatusSchema = z.enum(["NORMAL", "WARNING", "ERROR"]);

const testHarnessStorageNodeSchema = z
  .object({
    capacityBytes: z.number().int().min(0),
    name: z.string().min(1),
    status: storageNodeStatusSchema,
    usedBytes: z.number().int().min(0),
  })
  .superRefine((node, context) => {
    if (node.usedBytes > node.capacityBytes) {
      context.addIssue({
        code: "custom",
        message: "usedBytes must not exceed capacityBytes",
        path: ["usedBytes"],
      });
    }
  });

export const testHarnessStorageNodesSchema = z
  .array(testHarnessStorageNodeSchema)
  .superRefine((nodes, context) => {
    const seenNames = new Set<string>();
    nodes.forEach((node, index) => {
      if (seenNames.has(node.name)) {
        context.addIssue({
          code: "custom",
          message: "Storage node name must be unique",
          path: [index, "name"],
        });
      }
      seenNames.add(node.name);
    });
  });

type StoredStorageNode = {
  capacityBytes: number;
  name: string;
  status: StorageNodeStatus;
  usedBytes: number;
};

const storedStorageNodeSchema: z.ZodType<StoredStorageNode> = z.object({
  capacityBytes: z.number().int().min(0),
  name: z.string().min(1),
  status: storageNodeStatusSchema,
  usedBytes: z.number().int().min(0),
});

const storedStorageNodesSchema = z.array(storedStorageNodeSchema);

function storedToStorageNode(stored: StoredStorageNode): StorageNode {
  return {
    capacityBytes: stored.capacityBytes,
    isVirtual: true,
    name: stored.name,
    status: stored.status,
    usedBytes: stored.usedBytes,
  };
}

function inputToStored(
  input: z.infer<typeof testHarnessStorageNodeSchema>
): StoredStorageNode {
  return {
    capacityBytes: input.capacityBytes,
    name: input.name,
    status: input.status,
    usedBytes: input.usedBytes,
  };
}

async function readStored(): Promise<StoredStorageNode[]> {
  const raw = await getRedisClient().get(REDIS_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return storedStorageNodesSchema.parse(parsed);
  } catch {
    return [];
  }
}

export async function getTestHarnessStorageNodes(): Promise<StorageNode[]> {
  const stored = await readStored();
  return stored
    .map(storedToStorageNode)
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function setTestHarnessStorageNodes(
  input: TestHarnessStorageNodeInput[]
) {
  const validated = testHarnessStorageNodesSchema.parse(input);
  const client = getRedisClient();

  if (validated.length === 0) {
    await client.del(REDIS_KEY);
  } else {
    const stored = validated.map(inputToStored);
    await client.set(REDIS_KEY, JSON.stringify(stored));
  }
  return getTestHarnessStorageNodes();
}

export async function applyStorageTestHarness(
  realNodes: StorageNode[]
): Promise<StorageNode[]> {
  if (!env.TEST_HARNESS_ENABLED) {
    return realNodes;
  }

  const virtualNodes = await getTestHarnessStorageNodes();
  return [...realNodes, ...virtualNodes].sort((left, right) =>
    left.name.localeCompare(right.name)
  );
}
