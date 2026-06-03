"use client";

import { DataTable } from "@repo/next-table";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import type { Project } from "@/features/container/types";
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
