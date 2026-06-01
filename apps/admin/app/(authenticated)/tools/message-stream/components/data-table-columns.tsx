"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import type { MessageStream } from "@repo/services/tools";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui";
import { InfoIcon } from "lucide-react";

import { DataTableRowActions } from "./data-table-row-actions";

const columnHelper = createColumnHelper<MessageStream>();

export const columns = [
  columnHelper.accessor("name", {
    header: () => (
      <span className="flex items-center gap-1">
        名称
        <Tooltip>
          <TooltipTrigger>
            <InfoIcon className="size-4 text-muted-foreground" />
          </TooltipTrigger>
          <TooltipContent>
            消息流可以对应一个 topic、queue，或一组通过匹配规则命中的消息来源。
          </TooltipContent>
        </Tooltip>
      </span>
    ),
    meta: { displayName: "名称" },
    enableHiding: true,
  }),
  columnHelper.accessor("latestAt", {
    header: () => (
      <span className="flex items-center gap-1">
        最新采集时间
        <Tooltip>
          <TooltipTrigger>
            <InfoIcon className="size-4 text-muted-foreground" />
          </TooltipTrigger>
          <TooltipContent>
            该消息流下最近一条消息被监控系统采集到的时间，不代表业务系统发送、接收或消费该消息的时间。
          </TooltipContent>
        </Tooltip>
      </span>
    ),
    meta: { displayName: "最新采集时间" },
    cell: ({ getValue }) => {
      const value = getValue();
      return value ? ymdhms(new Date(value)) : "--";
    },
    enableHiding: true,
  }),
  columnHelper.display({
    id: "actions",
    header: "操作",
    meta: { width: 60, align: "right" },
    cell: ({ row }) => <DataTableRowActions row={row} />,
  }),
] as ColumnDef<MessageStream>[];
