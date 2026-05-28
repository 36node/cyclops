"use client";

import { DataTableRefreshButton, DataTableViewOptions } from "@repo/next-table";
import type { MessageStream } from "@repo/services/tools";
import { SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { useState } from "react";

type DataTableToolbarProps = {
  table: Table<MessageStream>;
};

export function DataTableToolbar({ table }: DataTableToolbarProps) {
  const [searchWord, setSearchWord] = useState(
    table.getColumn("name")?.getFilterValue() as string
  );

  // 处理搜索
  const handleSearch = (value: string | undefined) => {
    table.getColumn("name")?.setFilterValue(value);
  };

  return (
    <div className="flex items-center justify-between">
      <div className="flex flex-1 items-center gap-2">
        <SearchInput
          className="h-8 w-[220px] xl:w-[270px]"
          onSearch={handleSearch}
          onValueChange={setSearchWord}
          placeholder="请输入信息流"
          value={searchWord}
        />
      </div>

      <div className="-space-x-1 flex items-center">
        <DataTableViewOptions table={table} />
        <DataTableRefreshButton table={table} />
      </div>
    </div>
  );
}
