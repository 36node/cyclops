import { isEmpty } from "@repo/lib/lang";
import { FacetedFilter } from "@repo/ui/components/filter";
import type { Column } from "@tanstack/react-table";
import type * as React from "react";

type DataTableFacetedFilterProps<TData, TValue> = {
  column?: Column<TData, TValue>;
  title: string;
  searchPlaceholder?: string;
  loading?: boolean;
  loadingText?: string;
  multiple?: boolean;
  options: {
    label: string;
    // biome-ignore lint/suspicious/noExplicitAny: <explanation>
    value: any;
    icon?: React.ComponentType<{ className?: string }>;
  }[];
  className?: string;
  showCounts?: boolean;
};

export function DataTableFacetedFilter<TData, TValue>({
  column,
  title,
  searchPlaceholder,
  loading = false,
  loadingText = "加载中...",
  multiple,
  options,
  className,
  showCounts = true,
}: DataTableFacetedFilterProps<TData, TValue>) {
  const facets = showCounts ? column?.getFacetedUniqueValues() : undefined;
  // 保持原始值类型（string 或 number），避免被强制为 string 导致类型不匹配
  const filterValue = column?.getFilterValue();

  const handleReset = () => {
    column?.setFilterValue(undefined);
  };

  const handleChange = (value: unknown) => {
    column?.setFilterValue(
      multiple && Array.isArray(value) && isEmpty(value) ? undefined : value
    );
  };

  return (
    <FacetedFilter
      className={className}
      facets={facets}
      loading={loading}
      loadingText={loadingText}
      multiple={multiple}
      onChange={handleChange}
      onReset={handleReset}
      options={options}
      searchPlaceholder={searchPlaceholder}
      title={title}
      value={filterValue}
    />
  );
}
