"use client";

import type { MessageStream } from "@repo/services/tools";
import type { Row } from "@tanstack/react-table";

type DataTableRowActionsProps = {
  row: Row<MessageStream>;
};

export function DataTableRowActions({ row }: DataTableRowActionsProps) {
  const { name } = row.original;
  console.log("name", name);

  return <>查看消息详情</>;
}
