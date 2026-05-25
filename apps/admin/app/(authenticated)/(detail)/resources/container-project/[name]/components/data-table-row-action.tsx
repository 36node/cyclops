"use client";

import type { Repo } from "@repo/services/container";
import type { Row } from "@tanstack/react-table";
import { useState } from "react";

import { HistoryImageDialog } from "@/features/container/history-image-dialog";

type DataTableRowActionsProps = {
  row: Row<Repo>;
};

export function DataTableRowActions({ row }: DataTableRowActionsProps) {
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
        repoName={repo.name}
      />
    </>
  );
}
