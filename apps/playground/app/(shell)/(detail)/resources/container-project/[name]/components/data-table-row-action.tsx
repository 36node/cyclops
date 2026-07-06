"use client";

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from "@repo/ui";
import type { Row } from "@tanstack/react-table";
import { EllipsisIcon } from "lucide-react";

import type { Repo } from "@/lib/fixtures";

type DataTableRowActionsProps = {
  row: Row<Repo>;
};

export function DataTableRowActions({ row }: DataTableRowActionsProps) {
  const repo = row.original;

  function copyPullCommand() {
    const command = `docker pull harbor.example.com/${repo.name}:${repo.tags[0]}`;
    navigator.clipboard
      ?.writeText(command)
      .then(() => toast.success("拉取命令已复制"))
      .catch(() => toast.error("复制失败，请手动选中复制"));
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`${repo.name} 更多操作`}
          className="size-7 text-muted-foreground"
          size="icon"
          type="button"
          variant="ghost"
        >
          <EllipsisIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel className="font-semibold">
          更多操作
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={copyPullCommand}>
          复制拉取命令
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => toast.info("设计稿：历史版本对话框待设计")}
        >
          历史版本
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
