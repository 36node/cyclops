"use client";

import { DataTable } from "@repo/next-table";
import type { Alert } from "@repo/services/prometheus";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { columns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";

type AlertInstanceTableProps = {
  data: Alert[];
};

export function AlertInstanceTable({ data }: AlertInstanceTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <DataTable
      className="rounded-md"
      columns={columns}
      data={data}
      emptyDesc="暂无警报信息"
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
