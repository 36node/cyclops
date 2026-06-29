"use client";

import {
  DataTable,
  type DataTableMoreButtonProps,
  useDataTableSearch,
} from "@repo/next-table";
import { useRouter } from "next/navigation";
import { useCallback, useTransition } from "react";

import type { Repo } from "@/features/container/types";
import { createColumns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";
import { searchSchema } from "./schema";

type ContainerRepoTableProps = {
  data: Repo[];
  projectName: string;
  total: number;
  maxSize?: string;
  readonly?: boolean;
};

export function ContainerRepoTable({
  projectName,
  data,
  total,
  maxSize,
  readonly = false,
}: ContainerRepoTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const toolbar = useCallback(
    (props: DataTableMoreButtonProps<Repo>) => (
      <DataTableToolbar
        maxSize={maxSize}
        projectName={projectName}
        readonly={readonly}
        {...props}
      />
    ),
    [projectName, maxSize, readonly]
  );

  const tableSearch = useDataTableSearch({
    schema: searchSchema,
  });

  return (
    <DataTable
      columns={createColumns(readonly)}
      data={data}
      {...tableSearch}
      pending={isPending}
      refresh={() => {
        startTransition(() => {
          router.refresh();
        });
      }}
      rowCount={total}
      toolbarComponent={toolbar}
    />
  );
}
