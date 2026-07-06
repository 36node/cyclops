"use client";

import { DataTable } from "@repo/next-table";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import type { Repo } from "@/lib/fixtures";
import { columns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";

type ContainerRepoTableProps = {
  data: Repo[];
};

export function ContainerRepoTable({ data }: ContainerRepoTableProps) {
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
