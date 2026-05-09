"use client";

import { Button } from "@repo/ui/components/shadcn/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@repo/ui/components/shadcn/tooltip";
import { FileInputIcon } from "lucide-react";

type DataTableUploadButtonProps = {
  className?: string;
  label?: string;
  onClick?: () => void;
};

/** 通用数据表格上传按钮 */
export function DataTableUploadButton({
  className = "size-7",
  label = "上传",
  onClick,
}: DataTableUploadButtonProps) {
  return (
    <Tooltip delayDuration={1500}>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          className={className}
          onClick={onClick}
          size="icon"
          variant="ghost"
        >
          <FileInputIcon
            className="size-4 text-foreground/80 hover:text-foreground"
            strokeWidth={1.5}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
