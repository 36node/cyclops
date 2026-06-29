"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";

import type { Repo } from "@/features/container/types";
import { DataTableRowActions } from "./data-table-row-action";

const columnHelper = createColumnHelper<Repo>();

const MAX_SHOW = 5;

export function createColumns(readonly = false) {
  return [
    columnHelper.accessor("name", {
      header: "名称",
      enableHiding: true,
    }),
    columnHelper.accessor("tags", {
      header: "所有版本",
      cell: ({ getValue }) => getValue().slice(0, MAX_SHOW).join(", "),
      enableHiding: true,
    }),
    columnHelper.accessor("updatedAt", {
      header: "更新时间",
      cell: ({ getValue }) => ymdhms(new Date(getValue())),
      enableHiding: true,
    }),
    columnHelper.display({
      id: "actions",
      header: "操作",
      meta: { align: "right" },
      cell: ({ row }) => <DataTableRowActions readonly={readonly} row={row} />,
    }),
  ] as ColumnDef<Repo>[];
}
