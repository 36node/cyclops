"use client";

import {
  DataTableRefreshButton,
  DataTableResetButton,
  DataTableViewOptions,
} from "@repo/next-table";
import { SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { useState } from "react";

import type { Repo } from "@/lib/fixtures";

type DataTableToolbarProps = {
  table: Table<Repo>;
};

export function DataTableToolbar({ table }: DataTableToolbarProps) {
  const [searchWord, setSearchWord] = useState(
    table.getColumn("name")?.getFilterValue() as string
  );

  const handleSearch = (value: string | undefined) => {
    table.getColumn("name")?.setFilterValue(value);
  };

  const handleReset = () => {
    setSearchWord("");
    table.resetColumnFilters();
  };

  return (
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

      <div className="-space-x-1 flex items-center">
        <DataTableViewOptions table={table} />
        <DataTableRefreshButton table={table} />
      </div>
    </div>
  );
}
