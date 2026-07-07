"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import { useState } from "react";

import { HistoryImageDialog } from "@/features/container/history-image-dialog";
import type { Repo } from "@/features/container/types";

const columnHelper = createColumnHelper<Repo>();

const MAX_SHOW = 5;

function RepoNameCell({ repo, readonly }: { repo: Repo; readonly: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        className="cursor-pointer text-blue-500"
        onClick={() => setOpen(true)}
        type="button"
      >
        {repo.name}
      </button>
      <HistoryImageDialog
        onOpenChange={setOpen}
        open={open}
        projectName={repo.projectName}
        readonly={readonly}
        repoName={repo.name}
      />
    </>
  );
}

export function createColumns(readonly = false) {
  return [
    columnHelper.accessor("name", {
      header: "名称",
      cell: ({ row }) => (
        <RepoNameCell readonly={readonly} repo={row.original} />
      ),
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
