import { env } from "@repo/config";
import { getRedisClient } from "@repo/redis";
import z from "zod";

import type { Node, NodeStatus, TestHarnessNodeInput } from "./types";

/**
 * Redis 中存放虚拟节点列表的 key。
 *
 * 单 key + JSON 数组：写入即整体覆盖，避免维护索引；100 节点上限下 payload
 * 体积可控（< 100 KiB），读写都是 O(1) 调用。
 */
const REDIS_KEY = "cyclops:test-harness:nodes";

const nodeStatusSchema = z.enum(["RUNNING", "NOT_READY", "UNKNOWN"]);

const testHarnessNodeSchema = z
  .object({
    ageDays: z.number().int().min(0),
    diskMountpoint: z.string().nullable().optional(),
    diskTotalBytes: z.number().int().min(0),
    diskUsedBytes: z.number().int().min(0),
    internalIp: z.string().min(1),
    lastBootAt: z.coerce.date().nullable().optional(),
    name: z.string().min(1),
    status: nodeStatusSchema,
  })
  .refine((node) => node.diskUsedBytes <= node.diskTotalBytes, {
    message: "diskUsedBytes must be less than or equal to diskTotalBytes",
    path: ["diskUsedBytes"],
  });

export const testHarnessNodesSchema = z
  .array(testHarnessNodeSchema)
  .superRefine((nodes, context) => {
    const seenNames = new Set<string>();
    nodes.forEach((node, index) => {
      if (seenNames.has(node.name)) {
        context.addIssue({
          code: "custom",
          message: "Node name must be unique",
          path: [index, "name"],
        });
      }
      seenNames.add(node.name);
    });
  });

type StoredNode = {
  ageDays: number;
  diskMountpoint: string | null;
  diskTotalBytes: number;
  diskUsedBytes: number;
  internalIp: string;
  lastBootAt: string | null;
  name: string;
  status: NodeStatus;
};

const storedNodeSchema: z.ZodType<StoredNode> = z.object({
  ageDays: z.number().int().min(0),
  diskMountpoint: z.string().nullable(),
  diskTotalBytes: z.number().int().min(0),
  diskUsedBytes: z.number().int().min(0),
  internalIp: z.string().min(1),
  lastBootAt: z.string().nullable(),
  name: z.string().min(1),
  status: nodeStatusSchema,
});

const storedNodesSchema = z.array(storedNodeSchema);

function storedToNode(stored: StoredNode): Node {
  return {
    ageDays: stored.ageDays,
    diskMountpoint: stored.diskMountpoint,
    diskTotalBytes: stored.diskTotalBytes,
    diskUsedBytes: stored.diskUsedBytes,
    internalIp: stored.internalIp,
    isVirtual: true,
    lastBootAt: stored.lastBootAt ? new Date(stored.lastBootAt) : null,
    name: stored.name,
    status: stored.status,
  };
}

function inputToStored(
  input: z.infer<typeof testHarnessNodeSchema>
): StoredNode {
  const lastBootAt =
    input.lastBootAt instanceof Date ? input.lastBootAt.toISOString() : null;
  return {
    ageDays: input.ageDays,
    diskMountpoint: input.diskMountpoint ?? null,
    diskTotalBytes: input.diskTotalBytes,
    diskUsedBytes: input.diskUsedBytes,
    internalIp: input.internalIp,
    lastBootAt,
    name: input.name,
    status: input.status,
  };
}

async function readStored(): Promise<StoredNode[]> {
  const raw = await getRedisClient().get(REDIS_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return storedNodesSchema.parse(parsed);
  } catch {
    // 损坏的 payload 视为空列表，避免 GET 因历史脏数据被阻塞；
    // 下一次 PUT 会用合法数据覆盖。
    return [];
  }
}

export async function getTestHarnessNodes(): Promise<Node[]> {
  const stored = await readStored();
  return stored
    .map(storedToNode)
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function setTestHarnessNodes(input: TestHarnessNodeInput[]) {
  const validated = testHarnessNodesSchema.parse(input);
  const client = getRedisClient();

  if (validated.length === 0) {
    await client.del(REDIS_KEY);
  } else {
    const stored = validated.map(inputToStored);
    await client.set(REDIS_KEY, JSON.stringify(stored));
  }
  return getTestHarnessNodes();
}

export async function applyNodeTestHarness(realNodes: Node[]): Promise<Node[]> {
  if (!env.TEST_HARNESS_ENABLED) {
    return realNodes;
  }

  const virtualNodes = await getTestHarnessNodes();
  return [...realNodes, ...virtualNodes].sort((left, right) =>
    left.name.localeCompare(right.name)
  );
}
