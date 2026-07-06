"use client";

import { DataTable, type DataTableMoreButtonProps } from "@repo/next-table";
import { useCallback, useState } from "react";

import type { Repo } from "@/lib/fixtures";
import { createColumns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";
import { HistoryImageDialog } from "./history-image-dialog";

type ContainerRepoTableProps = {
  data: Repo[];
  projectName: string;
  readonly?: boolean;
};

export function ContainerRepoTable({
  data,
  projectName,
  readonly = false,
}: ContainerRepoTableProps) {
  // 纯前端内存数据：推送/删除只作用于本地状态，刷新页面即还原
  const [repos, setRepos] = useState(data);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogRepo, setDialogRepo] = useState<Repo | null>(null);

  function handleViewHistory(repo: Repo) {
    setDialogRepo(repo);
    setDialogOpen(true);
  }

  function handleTagsChange(repoName: string, tagNames: string[]) {
    setRepos((previous) => {
      if (tagNames.length === 0) {
        return previous.filter((repo) => repo.name !== repoName);
      }
      return previous.map((repo) =>
        repo.name === repoName ? { ...repo, tags: tagNames } : repo
      );
    });
  }

  const handlePushed = useCallback(
    (targetProject: string, imageName: string, tag: string) => {
      // 推送到其他项目时，当前表格无需变化
      if (targetProject !== projectName) {
        return;
      }
      const repoName = `${targetProject}/${imageName}`;
      const now = new Date().toISOString();
      setRepos((previous) => {
        const existing = previous.find((repo) => repo.name === repoName);
        if (!existing) {
          return [{ name: repoName, tags: [tag], updatedAt: now }, ...previous];
        }
        return previous.map((repo) =>
          repo.name === repoName
            ? {
                ...repo,
                tags: [tag, ...repo.tags.filter((item) => item !== tag)],
                updatedAt: now,
              }
            : repo
        );
      });
    },
    [projectName]
  );

  const toolbar = useCallback(
    (props: DataTableMoreButtonProps<Repo>) => (
      <DataTableToolbar
        onPushed={handlePushed}
        projectName={projectName}
        readonly={readonly}
        {...props}
      />
    ),
    [readonly, projectName, handlePushed]
  );

  const columns = createColumns({ onViewHistory: handleViewHistory });

  return (
    <>
      <DataTable columns={columns} data={repos} toolbarComponent={toolbar} />
      <HistoryImageDialog
        onOpenChange={setDialogOpen}
        onTagsChange={handleTagsChange}
        open={dialogOpen}
        readonly={readonly}
        repo={dialogRepo}
      />
    </>
  );
}
