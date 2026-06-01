"use client";

import { DataTableRefreshButton, DataTableViewOptions } from "@repo/next-table";
import type { Message } from "@repo/services/tools";
import { SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { useState } from "react";

type DataTableToolbarProps = {
  table: Table<Message>;
};

export function DataTableToolbar({ table }: DataTableToolbarProps) {
  const searchableColumns = table
    .getAllColumns()
    .filter((column) => column.columnDef.enableGlobalFilter === true);
  const labels = searchableColumns.map(
    (column) => column.columnDef.meta?.displayName ?? column.id
  );
  const [searchValue, setSearchValue] = useState(
    (table.getState().globalFilter as string | undefined) ?? ""
  );

  const handleSearch = (value: string) => {
    table.setGlobalFilter(value || undefined);
  };

  return (
    <div className="flex items-center justify-between">
      <div className="flex flex-1 items-center gap-2">
        {searchableColumns.length > 0 && (
          <SearchInput
            className="h-8 w-[220px] xl:w-[270px]"
            onSearch={handleSearch}
            onValueChange={setSearchValue}
            placeholder={`请输入${labels.join("/")}`}
            value={searchValue}
          />
        )}
      </div>

      <div className="-space-x-1 flex items-center">
        <DataTableViewOptions table={table} />
        <DataTableRefreshButton table={table} />
      </div>
    </div>
  );
}
