"use client";

import { DataTable } from "@repo/next-table";
import type { MessageStream } from "@repo/services/tools";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { columns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";

type MessageStreamTableProps = {
  data: MessageStream[];
};

export function MessageStreamTable({ data }: MessageStreamTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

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
