"use client";

import { DataTable } from "@repo/next-table";
import type { Message, MessageStreamKeyField } from "@repo/services/tools";
import { useRouter } from "next/navigation";
import { useMemo, useTransition } from "react";

import { buildColumns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";

type MessageDetailTableProps = {
  data: Message[];
  keyFields: MessageStreamKeyField[];
  summaryFields: string[];
};

export function MessageDetailTable({
  data,
  keyFields,
  summaryFields,
}: MessageDetailTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const columns = useMemo(
    () => buildColumns(keyFields, summaryFields),
    [keyFields, summaryFields]
  );

  return (
    <DataTable
      columns={columns}
      data={data}
      emptyDesc="暂无信息"
      pending={isPending}
      refresh={() => {
        startTransition(() => {
          router.refresh();
        });
      }}
      toolbarComponent={DataTableToolbar}
    />
  );
}
