"use client";

import {
  DataTableRefreshButton,
  DataTableResetButton,
  DataTableViewOptions,
} from "@repo/next-table";
import type { AlertRule } from "@repo/services/prometheus";
import { SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { useState } from "react";

import { StatusFilter } from "./status-filter";

type DataTableToolbarProps = {
  table: Table<AlertRule>;
};

export function DataTableToolbar({ table }: DataTableToolbarProps) {
  const [searchValue, setSearchValue] = useState(
    (table.getColumn("name")?.getFilterValue() as string | undefined) ?? ""
  );

  const handleSearch = (value: string) => {
    table.getColumn("name")?.setFilterValue(value || undefined);
  };

  const handleReset = () => {
    setSearchValue("");
    table.resetColumnFilters();
  };

  return (
    <div className="flex items-center justify-between">
      <div className="flex flex-1 items-center gap-2">
        <SearchInput
          className="h-8 w-[220px] xl:w-[270px]"
          onSearch={handleSearch}
          onValueChange={setSearchValue}
          placeholder="请输入名称"
          value={searchValue}
        />
        <StatusFilter column={table.getColumn("status")} />
        <DataTableResetButton onReset={handleReset} table={table} />
      </div>

      <div className="-space-x-1 flex items-center">
        <DataTableViewOptions table={table} />
        <DataTableRefreshButton table={table} />
      </div>
    </div>
  );
}
