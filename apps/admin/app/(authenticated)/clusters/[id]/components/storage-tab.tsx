import {
  listNodes,
  listStorageNodes,
  type MonitoringCluster,
} from "@repo/services/cyclops";
import { cn } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";

import {
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import {
  bytesAmount,
  MONO_SM,
  NO_DATA,
  SECTION_TITLE,
  UsageBar,
  usagePercent,
} from "@/features/clusters";
import { firstError, settled } from "@/features/clusters/data";
import { StoragesTable } from "@/features/monitoring/storages";
import { DataNote } from "./data-note";

type StorageTabProps = {
  scope: MonitoringCluster;
  /** 经网关上报指标的集群：只有各节点磁盘的数据 */
  gateway: boolean;
};

/** 「存储」tab：各节点的磁盘；管理集群再加上存储集群（Ceph）的节点 */
export async function StorageTab({ scope, gateway }: StorageTabProps) {
  const results = await Promise.allSettled([
    listNodes(scope),
    // 存储集群（Ceph）只有管理集群有，经网关上报的集群不采集
    scope.local ? listStorageNodes() : Promise.resolve(null),
  ] as const);
  const [nodesResult, cephResult] = results;
  const nodes = settled(nodesResult, []);
  const ceph = settled(cephResult, null);

  return (
    <div>
      <DataNote error={firstError(results)} />
      {gateway && (
        <div className="rounded-lg border bg-muted/40 px-3.5 py-2.5 text-[13px] text-muted-foreground">
          这个集群经网关上报指标，只有各节点磁盘的数据，没有存储集群的状态。
        </div>
      )}
      <div className={cn(TABLE_FRAME, gateway && "mt-3")}>
        <Table className="min-w-[640px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(TH, TABLE_FIRST)}>节点</TableHead>
              <TableHead className={TH}>挂载点</TableHead>
              <TableHead className={TH}>已用 / 容量</TableHead>
              <TableHead className={cn(TH, "w-[220px]")}>使用率</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {nodes.map((node) => (
              <TableRow className={TABLE_ROW} key={node.name}>
                <TableCell className={cn(TD, TABLE_FIRST, MONO_SM)}>
                  {node.name}
                </TableCell>
                <TableCell className={cn(TD, MONO_SM)}>
                  {node.diskMountpoint ?? "—"}
                </TableCell>
                <TableCell className={TD}>
                  {bytesAmount(node.diskUsedBytes, node.diskTotalBytes) ??
                    NO_DATA}
                </TableCell>
                <TableCell className={TD}>
                  <UsageBar
                    label={`${node.name} 磁盘使用率`}
                    percent={usagePercent(
                      node.diskUsedBytes,
                      node.diskTotalBytes
                    )}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {nodes.length === 0 && (
          <div className="border-t px-6 py-10 text-center text-muted-foreground text-sm">
            这个集群还没有上报节点磁盘的数据。
          </div>
        )}
      </div>
      {ceph && (
        <section className="mt-6 space-y-3">
          <h2 className={SECTION_TITLE}>存储集群（Ceph）的节点</h2>
          <StoragesTable nodes={ceph} />
        </section>
      )}
    </div>
  );
}
