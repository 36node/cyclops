"use client";

import { DataTableFacetedFilter } from "@repo/next-table";
import type { Column } from "@tanstack/react-table";

import { projectTypeOptions } from "./constants";

type FacetedFilterProps<TData, TValue> = {
  column?: Column<TData, TValue>;
  title?: string;
};

export function ProjectTypeFilter<TData, TValue>({
  column,
  title = "类型",
}: FacetedFilterProps<TData, TValue>) {
  return (
    <DataTableFacetedFilter
      column={column}
      options={projectTypeOptions}
      title={title}
    />
  );
}
