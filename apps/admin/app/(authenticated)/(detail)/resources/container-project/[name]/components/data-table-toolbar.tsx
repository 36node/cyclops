"use client";

import { DataTableRefreshButton, DataTableViewOptions } from "@repo/next-table";
import { Button, SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { BookUp2Icon } from "lucide-react";
import { useState } from "react";

import { PushImageDialog } from "@/features/container/push-image-dialog";
import type { Repo } from "@/features/container/types";

type DataTableToolbarProps = {
  projectName: string;
  table: Table<Repo>;
  maxSize?: string;
  readonly?: boolean;
};

export function DataTableToolbar({
  table,
  projectName,
  maxSize,
  readonly = false,
}: DataTableToolbarProps) {
  const [searchWord, setSearchWord] = useState(
    table.getColumn("name")?.getFilterValue() as string
  );

  const [dialogOpen, setDialogOpen] = useState(false);

  // 处理搜索
  const handleSearch = (value: string | undefined) => {
    table.getColumn("name")?.setFilterValue(value);
  };

  return (
    <>
      <div className="flex items-center justify-between">
        <div className="flex flex-1 items-center gap-2">
          <SearchInput
            className="h-8 w-[220px] xl:w-[270px]"
            onSearch={handleSearch}
            onValueChange={setSearchWord}
            placeholder="请输入镜像名"
            value={searchWord}
          />
        </div>

        <div className="flex items-center space-x-1">
          {!readonly && (
            <Button onClick={() => setDialogOpen(true)} variant="outline">
              <BookUp2Icon className="size-4" />
              推送镜像
            </Button>
          )}

          <div className="-space-x-1 flex">
            <DataTableViewOptions table={table} />
            <DataTableRefreshButton table={table} />
          </div>
        </div>
      </div>
      {!readonly && (
        <PushImageDialog
          maxSize={maxSize}
          onOpenChange={setDialogOpen}
          onSuccess={() => table.options.meta?.refresh?.()}
          open={dialogOpen}
          projectName={projectName}
        />
      )}
    </>
  );
}
