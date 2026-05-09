"use client";

import type { XlsxColumn } from "@repo/lib/xlsx";
import type { Table } from "@tanstack/react-table";
import { usePathname } from "next/navigation";

import { tableQueryToSearch } from "./helper";
import type { UseExportReturn } from "./use-export";
import { useExport } from "./use-export";
import { getTableHeader } from "./utils";

export type UseDataTableExportOptions<TData> = {
  /** 表格实例 */
  table: Table<TData>;
  /** 导出 API 路径（可选，默认 `${pathname}/export`） */
  apiEndpoint?: string;
  /** 自定义总行数（可选），覆盖 table.getRowCount() */
  totalRows?: number;
  /** 额外的默认查询条件 */
  defaultQuery?: Record<string, unknown>;
};

export type UseDataTableExportReturn = UseExportReturn;

/**
 * 表格导出 Hook（薄包装层）
 *
 * 从 Table 实例中提取列头、排序、过滤条件，转交给 `useExport` 处理。
 * `apiEndpoint` 默认由 `usePathname()` + `/export` 推导，无需手动传入。
 *
 * @example
 * ```typescript
 * const exporter = useDataTableExport({ table });
 *
 * <DataTableExporter {...exporter} filename="促销列表" />
 * ```
 */
export function useDataTableExport<TData>(
  options: UseDataTableExportOptions<TData>
): UseDataTableExportReturn {
  const {
    table,
    apiEndpoint: customEndpoint,
    defaultQuery,
    totalRows: customTotalRows,
  } = options;

  const pathname = usePathname();
  const apiEndpoint = customEndpoint ?? `${pathname}/export`;

  const totalRows =
    customTotalRows ??
    (table.options.manualPagination
      ? table.getRowCount()
      : countRows(table.getFilteredRowModel().rows));

  const headers: XlsxColumn[][] = getTableHeader(table);
  const tableState = table.getState();
  const query = tableQueryToSearch({
    sorting: tableState.sorting,
    columnFilters: tableState.columnFilters,
  });

  return useExport({
    totalRows,
    headers,
    apiEndpoint,
    query: { ...defaultQuery, ...query },
  });
}

// biome-ignore lint/suspicious/noExplicitAny: recursive row type
function countRows(rows: any[]): number {
  return rows.reduce((count, row) => {
    if (row.original?.isTotal) {
      return count;
    }
    if (!row.subRows?.length) {
      return count + 1;
    }
    return count + countRows(row.subRows);
  }, 0);
}
