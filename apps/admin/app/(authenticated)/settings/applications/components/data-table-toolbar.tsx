"use client";

import {
  DataTableAddButton,
  DataTableFacetedFilter,
  DataTableRefreshButton,
  DataTableResetButton,
  DataTableViewOptions,
} from "@repo/next-table";
import { SearchInput } from "@repo/ui";
import type { Table } from "@tanstack/react-table";
import { useState } from "react";

import type { ApplicationConfig } from "@/features/application";

type SiteOption = {
  label: string;
  value: string;
};

type DataTableToolbarProps = {
  onCreate: () => void;
  siteOptions: SiteOption[];
  table: Table<ApplicationConfig>;
};

export function DataTableToolbar({
  onCreate,
  siteOptions,
  table,
}: DataTableToolbarProps) {
  const [searchWord, setSearchWord] = useState(
    (table.getColumn("name")?.getFilterValue() as string) ?? ""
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
          placeholder="请输入名称"
          value={searchWord}
        />
        <DataTableFacetedFilter
          column={table.getColumn("site")}
          multiple
          options={siteOptions}
          searchPlaceholder="搜索站点剧本目录"
          title="站点剧本目录"
        />
        <DataTableResetButton onReset={handleReset} table={table} />
      </div>

      <div className="-space-x-1 flex items-center">
        <DataTableAddButton
          label="新增应用配置"
          onClick={onCreate}
          type="button"
        />
        <DataTableViewOptions table={table} />
        <DataTableRefreshButton table={table} />
      </div>
    </div>
  );
}
