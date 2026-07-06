"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import { Button } from "@repo/ui";

import type { Repo } from "@/lib/fixtures";

const columnHelper = createColumnHelper<Repo>();

const MAX_SHOW = 5;

type RepoColumnOptions = {
  onViewHistory: (repo: Repo) => void;
};

export function createColumns({ onViewHistory }: RepoColumnOptions) {
  return [
    columnHelper.accessor("name", {
      header: "名称",
      cell: ({ row }) => {
        const repo = row.original;
        return (
          <Button
            className="h-auto p-0 text-blue-500"
            onClick={() => onViewHistory(repo)}
            type="button"
            variant="link"
          >
            {repo.name}
          </Button>
        );
      },
      enableHiding: true,
    }),
    columnHelper.accessor("tags", {
      header: "所有版本",
      cell: ({ getValue }) => getValue().slice(0, MAX_SHOW).join(", "),
      enableHiding: true,
    }),
    columnHelper.accessor("updatedAt", {
      header: "更新时间",
      cell: ({ getValue }) => (
        <div className="w-full text-right tabular-nums">
          {ymdhms(new Date(getValue()))}
        </div>
      ),
      enableHiding: true,
      meta: { align: "right" },
    }),
  ] as ColumnDef<Repo>[];
}
