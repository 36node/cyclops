"use client";

import {
  type ColumnDef,
  DataTable,
  DataTableFacetedFilter,
  DataTableRefreshButton,
  DataTableResetButton,
  DataTableViewOptions,
  type WithChildren,
} from "@repo/next-table";
import { SearchInput } from "@repo/ui";
import { cn } from "@repo/ui/lib/utils";
import type { Table } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { useMemo, useTransition } from "react";

import { DiskUsageBar } from "./disk-usage-bar";
import { formatDateTime } from "./format";
import {
  NodeStatusBadge,
  NodeStatusDot,
  nodeStatusConfig,
} from "./node-status-badge";
import type { MonitoringNode, NodeStatus } from "./types";

const STATUS_OPTION_ORDER: NodeStatus[] = ["RUNNING", "NOT_READY", "UNKNOWN"];

const statusOptions = STATUS_OPTION_ORDER.map((status) => ({
  icon: ({ className }: { className?: string }) => (
    // FacetedFilter 给 icon 传 `mr-2 h-4 w-4 …`；用 size-auto 覆盖固定尺寸，
    // CommandItem 自己用 gap-2 (8px)，再叠加 -mr-0.5 抵消 2px，让 popover 里
    // dot↔文字 间距 = 6px，与表格行 NodeStatusBadge 的 gap-1.5 一致
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        className,
        "-mr-0.5 size-auto"
      )}
    >
      <NodeStatusDot status={status} />
    </span>
  ),
  label: nodeStatusConfig[status].label,
  value: status,
}));

function NodesTableToolbar({
  table,
}: {
  table: Table<WithChildren<MonitoringNode>>;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex flex-1 items-center gap-2">
        <SearchInput
          className="h-8 w-[271px]"
          onValueChange={(value) =>
            table.getColumn("name")?.setFilterValue(value || undefined)
          }
          placeholder="请输入节点名"
          value={
            (table.getColumn("name")?.getFilterValue() as string | undefined) ??
            ""
          }
        />
        <DataTableFacetedFilter
          column={table.getColumn("status")}
          multiple
          options={statusOptions}
          title="状态"
        />
        <DataTableResetButton table={table} />
      </div>
      <div className="-space-x-1 flex items-center">
        <DataTableViewOptions table={table} />
        <DataTableRefreshButton table={table} />
      </div>
    </div>
  );
}

export function NodesTable({
  defaultStatus,
  nodes,
}: {
  defaultStatus?: NodeStatus[];
  nodes: MonitoringNode[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const defaultColumnFilters = defaultStatus?.length
    ? [{ id: "status", value: defaultStatus }]
    : undefined;
  const showCluster = nodes.some((node) => node.cluster);
  const columns = useMemo<ColumnDef<WithChildren<MonitoringNode>>[]>(
    () => [
      ...(showCluster
        ? [
            {
              accessorKey: "cluster",
              cell: ({ row }) => (
                <span className="font-mono text-muted-foreground">
                  {row.original.cluster}
                </span>
              ),
              enableSorting: false,
              header: "集群",
              meta: { displayName: "集群" },
            } satisfies ColumnDef<WithChildren<MonitoringNode>>,
          ]
        : []),
      {
        accessorKey: "name",
        cell: ({ row }) => (
          <span className="truncate text-foreground">{row.original.name}</span>
        ),
        enableSorting: false,
        filterFn: "includesString",
        header: "节点名",
        meta: { displayName: "节点名" },
      },
      {
        accessorKey: "status",
        cell: ({ row }) => <NodeStatusBadge status={row.original.status} />,
        enableSorting: false,
        filterFn: (row, id, value) => {
          if (!Array.isArray(value) || value.length === 0) {
            return true;
          }
          return value.includes(row.getValue(id));
        },
        header: "状态",
        meta: { displayName: "状态" },
      },
      {
        accessorKey: "diskUsedBytes",
        cell: ({ row }) => (
          <DiskUsageBar
            totalBytes={row.original.diskTotalBytes}
            usedBytes={row.original.diskUsedBytes}
          />
        ),
        enableSorting: false,
        header: "硬盘容量",
        meta: { displayName: "硬盘容量" },
      },
      {
        accessorKey: "ageDays",
        cell: ({ row }) => `${row.original.ageDays}d`,
        enableSorting: false,
        header: "年龄",
        meta: { displayName: "年龄" },
      },
      {
        accessorKey: "lastBootAt",
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatDateTime(row.original.lastBootAt)}
          </span>
        ),
        enableSorting: false,
        header: "最后启动时间",
        meta: { align: "right", displayName: "最后启动时间" },
      },
    ],
    [showCluster]
  );

  return (
    <DataTable
      columns={columns}
      data={nodes}
      defaultColumnFilters={defaultColumnFilters}
      defaultPagination={{ pageIndex: 0, pageSize: 10 }}
      emptyDesc="暂无节点数据"
      pending={isPending}
      refresh={() => {
        startTransition(() => {
          router.refresh();
        });
      }}
      tableFixed
      toolbarComponent={NodesTableToolbar}
    />
  );
}
