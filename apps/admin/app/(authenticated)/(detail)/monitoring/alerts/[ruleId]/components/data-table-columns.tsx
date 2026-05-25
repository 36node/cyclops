"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import type { Alert } from "@repo/services/prometheus";
import { Truncatable } from "@repo/ui";
import { cn } from "@repo/ui/lib/utils";

const STATUS_COLORS = {
  ALERTING: "bg-red-500",
  PENDING: "bg-yellow-500",
  NORMAL: "bg-emerald-500",
} as const;

const columnHelper = createColumnHelper<Alert>();

function formatOccurredAt(value: string | null) {
  if (!value) {
    return null;
  }

  return ymdhms(new Date(value));
}

export const columns = [
  columnHelper.accessor("name", {
    header: "名称",
    cell: ({ getValue }) => getValue(),
    enableColumnFilter: true,
    enableHiding: true,
    meta: { width: 168 },
  }),
  columnHelper.accessor("status", {
    header: "状态",
    cell: ({ row }) => {
      const status = row.original.status;

      return (
        <div className="flex items-center">
          <span
            className={cn("mr-2 size-1 rounded-full", STATUS_COLORS[status])}
          />
          <span>{row.original.statusLabel}</span>
        </div>
      );
    },
    enableHiding: true,
    meta: { displayName: "状态", width: 72 },
  }),
  columnHelper.accessor("content", {
    header: "内容",
    cell: ({ getValue }) => <Truncatable>{getValue()}</Truncatable>,
    enableHiding: true,
  }),
  columnHelper.accessor("occurredAt", {
    header: "发生时间",
    cell: ({ getValue }) => (
      <div className="w-full text-right tabular-nums">
        {formatOccurredAt(getValue())}
      </div>
    ),
    enableHiding: true,
    meta: { width: 160, align: "right" },
  }),
] as ColumnDef<Alert>[];
