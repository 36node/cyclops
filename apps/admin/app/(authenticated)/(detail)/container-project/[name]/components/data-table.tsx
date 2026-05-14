"use client";

import { DataTable, useDataTableSearch } from "@repo/next-table";
import type { Repo } from "@repo/services/container";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { columns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";
import { searchSchema } from "./schema";

type ContainerRepoTableProps = {
  data: Repo[];
  total: number;
};

export function ContainerRepoTable({ data, total }: ContainerRepoTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const tableSearch = useDataTableSearch({
    schema: searchSchema,
  });

  return (
    <DataTable
      columns={columns}
      data={data}
      {...tableSearch}
      pending={isPending}
      refresh={() => {
        startTransition(() => {
          router.refresh();
        });
      }}
      rowCount={total}
      toolbarComponent={DataTableToolbar}
    />
  );
}
