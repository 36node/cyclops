"use client";

import { DataTable } from "@repo/next-table";
import type { AlertRule, AlertRuleStatus } from "@repo/services/prometheus";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { columns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";

type AlertsDataTableProps = {
  data: AlertRule[];
  defaultStatus?: AlertRuleStatus[];
};

export function AlertsDataTable({ data, defaultStatus }: AlertsDataTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const defaultColumnFilters = defaultStatus?.length
    ? [{ id: "status", value: defaultStatus }]
    : undefined;

  return (
    <DataTable
      className="rounded-md"
      columns={columns}
      data={data}
      defaultColumnFilters={defaultColumnFilters}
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
