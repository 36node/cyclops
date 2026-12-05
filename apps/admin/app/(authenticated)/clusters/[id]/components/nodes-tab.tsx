import {
  listNodeMetrics,
  listNodes,
  type MonitoringCluster,
  type Node,
  type NodeMetricSeries,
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
import { Tag, type TagTone } from "@/components/design/tag";
import {
  isHighUsage,
  LocalTime,
  MONO_SM,
  UsageBar,
  usagePercent,
} from "@/features/clusters";
import { firstError, settled } from "@/features/clusters/data";
import { DataNote, NoData } from "./data-note";

const NODE_STATUS: Record<Node["status"], { label: string; tone: TagTone }> = {
  RUNNING: { label: "就绪", tone: "ok" },
  NOT_READY: { label: "未就绪", tone: "bad" },
  UNKNOWN: { label: "未知", tone: "neutral" },
};

/** 每个节点最近一次的使用率（0–100）。曲线的名字就是节点名 */
function latestPercent(series: NodeMetricSeries[]): Map<string, number> {
  const latest = new Map<string, number>();
  for (const item of series) {
    const values = item.points
      .map((point) => point.v)
      .filter((value) => Number.isFinite(value));
    const last = values.at(-1);
    if (last !== undefined) {
      latest.set(item.label, Math.round(last * 100));
    }
  }
  return latest;
}

/** 一格使用率：百分比文字加用量条，到 90% 变黄；没有数据时不画 0% */
function UsageCell({
  label,
  percent,
}: {
  label: string;
  percent: number | null;
}) {
  if (percent === null) {
    return <NoData />;
  }
  return (
    <>
      <div
        className={cn(
          "mb-1 text-xs tabular-nums",
          isHighUsage(percent) && "text-amber-800 dark:text-amber-300"
        )}
      >
        {percent}%
      </div>
      <UsageBar label={label} percent={percent} warnAt={90} />
    </>
  );
}

/** 「节点」tab */
export async function NodesTab({ scope }: { scope: MonitoringCluster }) {
  const results = await Promise.allSettled([
    listNodes(scope),
    listNodeMetrics("cpu", "24h", scope),
    listNodeMetrics("memory", "24h", scope),
  ] as const);
  const [nodesResult, cpuResult, memoryResult] = results;
  const nodes = settled(nodesResult, []);
  const cpu = latestPercent(settled(cpuResult, []));
  const memory = latestPercent(settled(memoryResult, []));

  return (
    <div>
      <DataNote error={firstError(results)} />
      <div className={TABLE_FRAME}>
        <Table className="min-w-[820px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(TH, TABLE_FIRST)}>节点</TableHead>
              <TableHead className={TH}>状态</TableHead>
              <TableHead className={TH}>角色</TableHead>
              <TableHead className={cn(TH, "w-[170px]")}>CPU</TableHead>
              <TableHead className={cn(TH, "w-[170px]")}>内存</TableHead>
              <TableHead className={cn(TH, "w-[170px]")}>磁盘</TableHead>
              <TableHead className={TH}>上次启动</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {nodes.map((node) => (
              <TableRow className={TABLE_ROW} key={node.name}>
                <TableCell className={cn(TD, TABLE_FIRST, MONO_SM)}>
                  {node.name}
                </TableCell>
                <TableCell className={TD}>
                  <Tag tone={NODE_STATUS[node.status].tone}>
                    {NODE_STATUS[node.status].label}
                  </Tag>
                </TableCell>
                <TableCell className={TD}>
                  <NoData />
                </TableCell>
                <TableCell className={TD}>
                  <UsageCell
                    label={`${node.name} CPU 使用率`}
                    percent={cpu.get(node.name) ?? null}
                  />
                </TableCell>
                <TableCell className={TD}>
                  <UsageCell
                    label={`${node.name} 内存使用率`}
                    percent={memory.get(node.name) ?? null}
                  />
                </TableCell>
                <TableCell className={TD}>
                  <UsageCell
                    label={`${node.name} 磁盘使用率`}
                    percent={usagePercent(
                      node.diskUsedBytes,
                      node.diskTotalBytes
                    )}
                  />
                </TableCell>
                <TableCell className={cn(TD, "text-[13px]")}>
                  <LocalTime value={node.lastBootAt?.toISOString()} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {nodes.length === 0 && (
          <div className="border-t px-6 py-10 text-center text-muted-foreground text-sm">
            这个集群还没有上报节点。
          </div>
        )}
      </div>
    </div>
  );
}
