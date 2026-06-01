"use client";

import type { MessageStream } from "@repo/services/tools";
import { DetailLink } from "@repo/ui";
import type { Row } from "@tanstack/react-table";

type DataTableRowActionsProps = {
  row: Row<MessageStream>;
};

export function DataTableRowActions({ row }: DataTableRowActionsProps) {
  const { id } = row.original;
  const href = `/tools/message-stream/${encodeURIComponent(id)}`;

  return (
    <DetailLink className="text-blue-500" href={href}>
      查看消息详情
    </DetailLink>
  );
}
