"use client";

import { cn } from "@repo/ui";
import { Button } from "@repo/ui/components/shadcn/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@repo/ui/components/shadcn/tooltip";
import { FileOutputIcon } from "lucide-react";

type DataTableExportButtonProps = {
  className?: string;
  label?: string;
  onClick?: () => void;
};

/** 通用数据表格导出按钮 */
export function DataTableExportButton({
  className,
  label = "导出",
  onClick,
}: DataTableExportButtonProps) {
  return (
    <Tooltip delayDuration={1500}>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          className={cn("size-7", className)}
          onClick={onClick}
          size="icon"
          variant="ghost"
        >
          <FileOutputIcon
            className="size-4 text-foreground/80 hover:text-foreground"
            strokeWidth={1.5}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
