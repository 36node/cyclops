"use client";

import { Button } from "@repo/ui/components/shadcn/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@repo/ui/components/shadcn/tooltip";
import { cn } from "@repo/ui/lib/utils";
import type { Table } from "@tanstack/react-table";
import { RefreshCwIcon } from "lucide-react";
import { useCallback } from "react";

type DataTableRefreshButtonProps<TData = unknown> = {
  className?: string;
  /** table 实例，通过 meta.refresh 触发刷新 */
  table: Table<TData>;
};

/**
 * 通用数据表格刷新按钮
 *
 * 通过 table.options.meta.refresh() 触发刷新（useRefresh 提供），
 * 自动触发表格 loading 遮罩。
 *
 * 按钮状态与 table.options.meta.pending 同步：
 * - 点击后旋转动画持续到数据返回（pending 变为 false），与表格遮罩一致
 * - pending 期间按钮 disabled，天然防止重复点击
 */
export function DataTableRefreshButton<TData = unknown>({
  className,
  table,
}: DataTableRefreshButtonProps<TData>) {
  const pending = !!table.options.meta?.pending;

  const handleClick = useCallback(() => {
    if (pending) {
      return;
    }
    table.options.meta?.refresh?.();
  }, [table, pending]);

  return (
    <Tooltip delayDuration={1500}>
      <TooltipTrigger asChild>
        <Button
          aria-label="刷新"
          className={cn("size-7", className)}
          disabled={pending}
          onClick={handleClick}
          size="icon"
          variant="ghost"
        >
          <RefreshCwIcon
            className={cn(
              "size-4 text-foreground/80 hover:text-foreground",
              pending && "animate-spin"
            )}
            strokeWidth={1.5}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>刷新</TooltipContent>
    </Tooltip>
  );
}
