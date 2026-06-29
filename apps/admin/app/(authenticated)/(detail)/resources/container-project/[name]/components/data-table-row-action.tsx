"use client";

import type { Row } from "@tanstack/react-table";
import { useState } from "react";

import { HistoryImageDialog } from "@/features/container/history-image-dialog";
import type { Repo } from "@/features/container/types";

type DataTableRowActionsProps = {
  row: Row<Repo>;
  readonly?: boolean;
};

export function DataTableRowActions({
  row,
  readonly = false,
}: DataTableRowActionsProps) {
  const repo = row.original;
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <>
      <button
        className="cursor-pointer"
        onClick={() => setDialogOpen(true)}
        type="button"
      >
        查看历史镜像
      </button>
      <HistoryImageDialog
        onOpenChange={setDialogOpen}
        open={dialogOpen}
        projectName={repo.projectName}
        readonly={readonly}
        repoName={repo.name}
      />
    </>
  );
}
