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

import { DiskUsageBar } from "../nodes/disk-usage-bar";
import { formatBytes } from "./format";
import {
  StorageNodeStatusBadge,
  StorageNodeStatusDot,
  storageNodeStatusConfig,
} from "./storage-status-badge";
import type { MonitoringStorageNode, StorageNodeStatus } from "./types";

const STATUS_OPTION_ORDER: StorageNodeStatus[] = ["NORMAL", "WARNING", "ERROR"];

const statusOptions = STATUS_OPTION_ORDER.map((status) => ({
  icon: ({ className }: { className?: string }) => (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        className,
        "-mr-0.5 size-auto"
      )}
    >
      <StorageNodeStatusDot status={status} />
    </span>
  ),
  label: storageNodeStatusConfig[status].label,
  value: status,
}));

function StoragesTableToolbar({
  table,
}: {
  table: Table<WithChildren<MonitoringStorageNode>>;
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

export function StoragesTable({ nodes }: { nodes: MonitoringStorageNode[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const columns = useMemo<ColumnDef<WithChildren<MonitoringStorageNode>>[]>(
    () => [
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
        cell: ({ row }) => (
          <StorageNodeStatusBadge status={row.original.status} />
        ),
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
        accessorKey: "usedBytes",
        cell: ({ row }) => (
          <DiskUsageBar
            totalBytes={row.original.capacityBytes}
            usedBytes={row.original.usedBytes}
          />
        ),
        enableSorting: false,
        header: "容量使用量",
        meta: { displayName: "容量使用量" },
      },
      {
        accessorKey: "capacityBytes",
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatBytes(row.original.capacityBytes)}
          </span>
        ),
        enableSorting: false,
        header: "容量",
        meta: { align: "right", displayName: "容量" },
      },
    ],
    []
  );

  return (
    <DataTable
      columns={columns}
      data={nodes}
      defaultPagination={{ pageIndex: 0, pageSize: 10 }}
      emptyDesc="暂无节点数据"
      pending={isPending}
      refresh={() => {
        startTransition(() => {
          router.refresh();
        });
      }}
      tableFixed
      toolbarComponent={StoragesTableToolbar}
    />
  );
}
