"use client";

import { DataTableRefreshButton, DataTableViewOptions } from "@repo/next-table";
import type { Alert } from "@repo/services/prometheus";
import { SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { useState } from "react";

type DataTableToolbarProps = {
  table: Table<Alert>;
};

export function DataTableToolbar({ table }: DataTableToolbarProps) {
  const [searchValue, setSearchValue] = useState(
    (table.getColumn("content")?.getFilterValue() as string | undefined) ?? ""
  );

  const handleSearch = (value: string) => {
    table.getColumn("content")?.setFilterValue(value || undefined);
  };

  return (
    <div className="flex items-center justify-between">
      <div className="flex flex-1 items-center gap-2">
        <SearchInput
          className="h-8 w-[220px] xl:w-[270px]"
          onSearch={handleSearch}
          onValueChange={setSearchValue}
          placeholder="请输入内容"
          value={searchValue}
        />
      </div>

      <div className="-space-x-1 flex items-center">
        <DataTableViewOptions table={table} />
        <DataTableRefreshButton table={table} />
      </div>
    </div>
  );
}
