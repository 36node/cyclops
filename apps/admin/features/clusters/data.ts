import {
  type ClusterScope,
  getStorageCapacitySummary,
  listNodes,
  type Node,
} from "@repo/services/cyclops";

export type DiskTotals = { usedBytes: number; capacityBytes: number };

/** 各节点磁盘（每个节点上报的那个挂载点）加起来 */
export function sumNodeDisks(nodes: Node[]): DiskTotals {
  return nodes.reduce<DiskTotals>(
    (total, node) => ({
      usedBytes: total.usedBytes + node.diskUsedBytes,
      capacityBytes: total.capacityBytes + node.diskTotalBytes,
    }),
    { usedBytes: 0, capacityBytes: 0 }
  );
}

/**
 * 总览卡片上的「存储」：管理集群有存储集群（Ceph）时用它的容量，
 * 其它集群只有各节点磁盘的数据，用节点磁盘的合计。查不出来时返回 null。
 */
export async function getClusterStorage(
  cluster: ClusterScope
): Promise<DiskTotals | null> {
  try {
    if (cluster.local) {
      const ceph = await getStorageCapacitySummary();
      if (ceph.capacityBytes > 0) {
        return { usedBytes: ceph.usedBytes, capacityBytes: ceph.capacityBytes };
      }
    }
    const disks = sumNodeDisks(await listNodes(cluster));
    return disks.capacityBytes > 0 ? disks : null;
  } catch {
    return null;
  }
}

/** allSettled 的一项：成功取值，失败取默认值 */
export function settled<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === "fulfilled" ? result.value : fallback;
}

/** allSettled 里第一个失败的原因 */
export function firstError(
  results: readonly PromiseSettledResult<unknown>[]
): string | undefined {
  const failed = results.find((result) => result.status === "rejected");
  if (failed?.status !== "rejected") {
    return;
  }
  return failed.reason instanceof Error
    ? failed.reason.message
    : "数据加载失败";
}
