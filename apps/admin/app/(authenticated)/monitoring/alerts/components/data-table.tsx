"use client";

import { DataTable } from "@repo/next-table";
import type { AlertRule } from "@repo/services/prometheus";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { columns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";

type AlertsDataTableProps = {
  data: AlertRule[];
};

export function AlertsDataTable({ data }: AlertsDataTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <DataTable
      className="rounded-md"
      columns={columns}
      data={data}
      defaultSorting={[{ id: "occurredAt", desc: true }]}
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
