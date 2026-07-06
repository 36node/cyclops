"use client";

import {
  DataTableFacetedFilter,
  DataTableRefreshButton,
  DataTableResetButton,
  DataTableViewOptions,
} from "@repo/next-table";
import { SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { useState } from "react";

import type { Project } from "@/lib/fixtures";

const projectTypeOptions = [
  { label: "Project", value: "Project" },
  { label: "Proxy Cache", value: "Proxy cache" },
];

type DataTableToolbarProps = {
  table: Table<Project>;
};

export function DataTableToolbar({ table }: DataTableToolbarProps) {
  const [searchWord, setSearchWord] = useState(
    table.getColumn("name")?.getFilterValue() as string
  );

  // 处理搜索
  const handleSearch = (value: string | undefined) => {
    table.getColumn("name")?.setFilterValue(value);
  };

  // 重置所有过滤条件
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
          placeholder="请输入仓库名"
          value={searchWord}
        />
        <DataTableFacetedFilter
          column={table.getColumn("type")}
          options={projectTypeOptions}
          title="类型"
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
