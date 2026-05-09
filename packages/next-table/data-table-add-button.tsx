"use client";

import { cn } from "@repo/ui";
import { Button } from "@repo/ui/components/shadcn/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@repo/ui/components/shadcn/tooltip";
import { PlusIcon } from "lucide-react";
import type { ComponentPropsWithRef } from "react";

type DataTableAddButtonProps = Omit<
  ComponentPropsWithRef<typeof Button>,
  "size" | "variant" | "aria-label"
> & {
  label?: string;
};

/** 通用数据表格新增按钮，作为 DialogTrigger 的子元素使用 */
export function DataTableAddButton({
  className,
  label = "新增",
  ref,
  ...props
}: DataTableAddButtonProps) {
  return (
    <Tooltip delayDuration={1500}>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          className={cn("size-7", className)}
          ref={ref}
          size="icon"
          variant="ghost"
          {...props}
        >
          <PlusIcon
            className="size-4 text-foreground/80 hover:text-foreground"
            strokeWidth={1.5}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
