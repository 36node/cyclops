"use client";

import { DataTable } from "@repo/next-table";
import type { Project } from "@repo/services/container";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { columns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";

type ContainerProjectTableProps = {
  data: Project[];
};

export function ContainerProjectTable({ data }: ContainerProjectTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <DataTable
      columns={columns}
      data={data}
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
