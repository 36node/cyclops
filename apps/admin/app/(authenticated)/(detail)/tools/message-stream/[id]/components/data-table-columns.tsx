"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import type { Message, MessageStreamKeyField } from "@repo/services/tools";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui";
import { InfoIcon } from "lucide-react";

const columnHelper = createColumnHelper<Message>();

function canReadProperty(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getByPath(data: unknown, path: string) {
  let current = data;

  for (const segment of path.split(".")) {
    if (!canReadProperty(current)) {
      return;
    }

    current = current[segment];
  }

  return current;
}

function toText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  if (value === null || value === undefined) {
    return "";
  }

  return JSON.stringify(value) ?? "";
}

function buildSummary(data: unknown, fields: string[]) {
  if (fields.length > 0) {
    return fields
      .map((field) => `${field}=${toText(getByPath(data, field))}`)
      .join(", ");
  }

  return toText(data);
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return toText(value);
  }
}

export function buildColumns(
  keyFields: MessageStreamKeyField[],
  summaryFields: string[]
) {
  return [
    columnHelper.accessor("id", {
      header: "ID",
      enableGlobalFilter: false,
      enableHiding: true,
      meta: { displayName: "ID" },
    }),
    columnHelper.accessor("source", {
      header: () => (
        <span className="flex items-center gap-1">
          来源地址
          <Tooltip>
            <TooltipTrigger>
              <InfoIcon className="size-4 text-muted-foreground" />
            </TooltipTrigger>
            <TooltipContent>
              消息实际命中的来源 topic /
              地址（消息流可由含通配符的订阅模式匹配多个来源地址）。
            </TooltipContent>
          </Tooltip>
        </span>
      ),
      enableGlobalFilter: false,
      enableHiding: true,
      meta: { displayName: "来源地址" },
    }),
    ...keyFields.map((field) =>
      columnHelper.accessor((row) => toText(getByPath(row.data, field.path)), {
        id: `key:${field.path}`,
        header: field.label,
        enableGlobalFilter: field.searchable ?? false,
        enableHiding: true,
        meta: { displayName: field.label },
      })
    ),
    columnHelper.accessor((row) => buildSummary(row.data, summaryFields), {
      id: "summary",
      header: "Payload摘要",
      cell: ({ getValue, row }) => {
        const summary = getValue();

        return (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-default">{`${summary}...`}</span>
            </TooltipTrigger>
            <TooltipContent className="max-w-[480px] p-0">
              <pre className="max-h-[400px] overflow-auto whitespace-pre-wrap break-all p-3 font-mono text-xs leading-relaxed">
                {formatJson(row.original.data)}
              </pre>
            </TooltipContent>
          </Tooltip>
        );
      },
      enableGlobalFilter: false,
      enableHiding: true,
      meta: { displayName: "Payload摘要" },
    }),
    columnHelper.accessor("collectedAt", {
      header: "采集时间",
      cell: ({ getValue }) => (
        <div className="w-full text-right tabular-nums">
          {ymdhms(new Date(getValue()))}
        </div>
      ),
      enableGlobalFilter: false,
      enableHiding: true,
      meta: { align: "right", displayName: "采集时间", width: 180 },
    }),
  ] as ColumnDef<Message>[];
}
