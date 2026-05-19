"use client";

import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@repo/ui";
import { generatePaginationRange } from "@repo/ui/components/data-table/helper";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

const ELLIPSIS_JUMP_PAGES = 5;

function clampPage(page: number, totalPages: number): number {
  if (totalPages <= 1) {
    return 0;
  }
  return Math.min(Math.max(page, 0), totalPages - 1);
}

export type InstancePaginationProps = {
  currentPage: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
  showTotal?: boolean;
};

export function InstancePagination({
  currentPage,
  totalPages,
  total,
  onPageChange,
  showTotal = false,
}: InstancePaginationProps) {
  if (totalPages <= 0) {
    return null;
  }

  const range = generatePaginationRange(currentPage, totalPages);

  const handleEllipsisClick = (direction: "left" | "right") => {
    if (direction === "left") {
      onPageChange(clampPage(currentPage - ELLIPSIS_JUMP_PAGES, totalPages));
      return;
    }
    onPageChange(clampPage(currentPage + ELLIPSIS_JUMP_PAGES, totalPages));
  };

  const canPrev = currentPage > 0;
  const canNext = currentPage < totalPages - 1;

  return (
    <div className="flex items-center justify-between gap-2">
      {showTotal ? (
        <div className="font-medium text-muted-foreground text-sm">
          共 {total} 行
        </div>
      ) : (
        <div />
      )}
      <Pagination className="mx-0 w-fit justify-end">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              className={`h-8 px-3 ${
                canPrev ? "cursor-pointer" : "pointer-events-none opacity-50"
              }`}
              onClick={(event) => {
                event.preventDefault();
                if (canPrev) {
                  onPageChange(currentPage - 1);
                }
              }}
            >
              <ChevronLeftIcon className="h-4 w-4" />
              <span className="sr-only sm:not-sr-only sm:ml-2">上一页</span>
            </PaginationPrevious>
          </PaginationItem>
          {range.map((entry, index) => {
            if (entry === "ellipsis") {
              const isLeft = index < range.length / 2;
              return (
                <PaginationItem key={`ellipsis-${isLeft ? "left" : "right"}`}>
                  <PaginationEllipsis
                    className="hidden cursor-pointer hover:bg-accent md:inline-flex"
                    onClick={() =>
                      handleEllipsisClick(isLeft ? "left" : "right")
                    }
                  />
                </PaginationItem>
              );
            }
            return (
              <PaginationItem key={entry}>
                <PaginationLink
                  className="hidden cursor-pointer md:inline-flex"
                  isActive={entry === currentPage}
                  onClick={(event) => {
                    event.preventDefault();
                    if (entry !== currentPage) {
                      onPageChange(entry);
                    }
                  }}
                  size="sm"
                >
                  {entry + 1}
                </PaginationLink>
              </PaginationItem>
            );
          })}
          <PaginationItem>
            <PaginationNext
              className={`h-8 px-3 ${
                canNext ? "cursor-pointer" : "pointer-events-none opacity-50"
              }`}
              onClick={(event) => {
                event.preventDefault();
                if (canNext) {
                  onPageChange(currentPage + 1);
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
  );
}
