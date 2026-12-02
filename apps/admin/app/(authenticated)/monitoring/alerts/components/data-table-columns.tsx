"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import type { AlertRule } from "@repo/services/cyclops";
import { DetailLink, Truncatable } from "@repo/ui";
import { cn } from "@repo/ui/lib/utils";
import { useSearchParams } from "next/navigation";

import { STATUS_COLORS } from "./constants";

const columnHelper = createColumnHelper<AlertRule>();

function formatOccurredAt(value: string | null) {
  if (!value) {
    return null;
  }

  return ymdhms(new Date(value));
}

/** 规则详情的链接。带上当前选的集群，详情里只列这个集群的告警实例 */
function AlertRuleLink({ id, name }: { id: string; name: string }) {
  const cluster = useSearchParams().get("env");
  const query = cluster ? `?env=${encodeURIComponent(cluster)}` : "";
  return (
    <DetailLink
      className="text-blue-500"
      href={`/monitoring/alerts/${id}${query}`}
    >
      <Truncatable>{name}</Truncatable>
    </DetailLink>
  );
}

export const columns = [
  columnHelper.accessor("name", {
    header: "名称",
    cell: ({ row }) => {
      const { name, status, id } = row.original;
      if (status === "NORMAL") {
        return name;
      }

      return <AlertRuleLink id={id} name={name} />;
    },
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
    enableColumnFilter: true,
    enableHiding: true,
    filterFn: (row, columnId, value) => {
      if (!value) {
        return true;
      }

      const values = Array.isArray(value) ? value : [value];
      return values.includes(row.getValue(columnId));
    },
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
] as ColumnDef<AlertRule>[];
