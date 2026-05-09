"use client";

import {
  type SelectionType,
  TreeFilter,
  type TreeFilterProps,
} from "@repo/ui/components/filter";
import type { Column } from "@tanstack/react-table";

type DataTableTreeFilterProps<
  TData,
  TValue,
  TMultiple extends boolean = false,
> = Omit<
  TreeFilterProps<TData, TMultiple>,
  "defaultValue" | "value" | "onChange"
> & {
  column?: Column<TData, TValue>;
};

function normalizeSelection<TMultiple extends boolean>(
  filterValue: unknown,
  isMultiple: boolean
): SelectionType<TMultiple> {
  if (isMultiple) {
    if (Array.isArray(filterValue)) {
      return filterValue.filter(
        (item): item is string => typeof item === "string" && item.length > 0
      ) as SelectionType<TMultiple>;
    }
    if (typeof filterValue === "string" && filterValue.length > 0) {
      return [filterValue] as SelectionType<TMultiple>;
    }
    return [] as unknown as SelectionType<TMultiple>;
  }

  if (typeof filterValue === "string" && filterValue.length > 0) {
    return filterValue as SelectionType<TMultiple>;
  }

  return null as SelectionType<TMultiple>;
}

function toFilterValue<TMultiple extends boolean>(
  value: SelectionType<TMultiple> | undefined,
  isMultiple: boolean
): string | string[] | undefined {
  if (isMultiple) {
    if (Array.isArray(value) && value.length > 0) {
      return value;
    }
    return;
  }

  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return;
}

export function DataTableTreeFilter<
  TData,
  TValue,
  TMultiple extends boolean = false,
>({ column, ...props }: DataTableTreeFilterProps<TData, TValue, TMultiple>) {
  const filterValue = column?.getFilterValue();
  const isMultiple = props.multiple as boolean;
  const value = normalizeSelection<TMultiple>(filterValue, isMultiple);

  const handleChange = (newValue?: SelectionType<TMultiple>) => {
    column?.setFilterValue(toFilterValue(newValue, isMultiple));
  };

  return <TreeFilter onChange={handleChange} value={value} {...props} />;
}
