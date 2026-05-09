"use client";

import { Button } from "@repo/ui/components/shadcn/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@repo/ui/components/shadcn/pagination";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/components/shadcn/select";
import type { Table } from "@tanstack/react-table";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

const PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100];

type DataTableSimplePaginationProps<TData> = {
  table: Table<TData>;
  /** 是否还有更多数据（由调用方通过 size+1 策略判断） */
  hasMore: boolean;
};

/**
 * 精简分页组件 — 适用于大数据量、无总数的场景
 *
 * - 左侧：「返回第一页」按钮（仅非第一页时显示）
 * - 右侧：每页条数选择 + 上一页/下一页
 * - 不显示总数、不显示页码
 */
export function DataTableSimplePagination<TData>({
  table,
  hasMore,
}: DataTableSimplePaginationProps<TData>) {
  const currentPage = table.getState().pagination.pageIndex ?? 0;
  const size = table.getState().pagination.pageSize;
  const canPrevious = currentPage > 0;
  const canNext = hasMore;

  return (
    <div className="flex items-center justify-between">
      <div>
        <Button
          className="h-8 text-sm"
          disabled={!canPrevious}
          onClick={() => table.setPageIndex(0)}
          size="sm"
          variant="ghost"
        >
          返回第一页
        </Button>
      </div>
      <div className="flex items-center gap-6">
        <div className="hidden items-center gap-2 font-medium lg:flex">
          <span className="shrink-0 whitespace-nowrap text-sm">每页</span>
          <Select
            onValueChange={(val: string) => {
              table.setPageSize(Number(val));
            }}
            value={`${size}`}
          >
            <SelectTrigger className="h-8! w-fit text-sm focus-visible:border-input focus-visible:ring-0">
              <SelectValue placeholder={`${size}`} />
            </SelectTrigger>
            <SelectContent side="top">
              {PAGE_SIZE_OPTIONS.map((pageSize) => (
                <SelectItem key={pageSize} value={`${pageSize}`}>
                  {pageSize}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="whitespace-nowrap text-sm">条</span>
        </div>

        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                className={`h-8 px-3 ${canPrevious ? "cursor-pointer" : "pointer-events-none opacity-50"}`}
                onClick={(e: React.MouseEvent) => {
                  e.preventDefault();
                  if (canPrevious) {
                    table.previousPage();
                  }
                }}
              >
                <ChevronLeftIcon className="h-4 w-4" />
                <span className="sr-only sm:not-sr-only sm:ml-2">上一页</span>
              </PaginationPrevious>
            </PaginationItem>
            <PaginationItem>
              <PaginationNext
                className={`h-8 px-3 ${canNext ? "cursor-pointer" : "pointer-events-none opacity-50"}`}
                onClick={(e: React.MouseEvent) => {
                  e.preventDefault();
                  if (canNext) {
                    table.nextPage();
                  }
                }}
              >
                <span className="sr-only sm:not-sr-only sm:mr-2">下一页</span>
                <ChevronRightIcon className="h-4 w-4" />
              </PaginationNext>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>
    </div>
  );
}
