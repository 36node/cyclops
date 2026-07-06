"use client";

import {
  DataTableRefreshButton,
  DataTableResetButton,
  DataTableViewOptions,
} from "@repo/next-table";
import { Button, SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { BookUp2Icon } from "lucide-react";
import { useState } from "react";

import type { Repo } from "@/lib/fixtures";
import { PushImageDialog } from "./push-image-dialog";

type DataTableToolbarProps = {
  table: Table<Repo>;
  projectName: string;
  readonly?: boolean;
  onPushed: (projectName: string, imageName: string, tag: string) => void;
};

export function DataTableToolbar({
  table,
  projectName,
  readonly = false,
  onPushed,
}: DataTableToolbarProps) {
  const [searchWord, setSearchWord] = useState(
    table.getColumn("name")?.getFilterValue() as string
  );

  const [dialogOpen, setDialogOpen] = useState(false);

  const handleSearch = (value: string | undefined) => {
    table.getColumn("name")?.setFilterValue(value);
  };

  const handleReset = () => {
    setSearchWord("");
    table.resetColumnFilters();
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
          <DataTableResetButton onReset={handleReset} table={table} />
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
          onOpenChange={setDialogOpen}
          onPushed={onPushed}
          open={dialogOpen}
          projectName={projectName}
        />
      )}
    </>
  );
}
