import type { Node } from "@repo/services/cyclops";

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
