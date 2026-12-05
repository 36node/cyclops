"use client";

import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@repo/ui";
import { CheckIcon, SlidersHorizontalIcon } from "lucide-react";

export type AppsView = "all" | "problems" | "upgradable";

export type AppsViewOption = { key: AppsView; label: string; count: number };

type ViewMenuProps = {
  value: AppsView;
  options: AppsViewOption[];
  onChange: (value: AppsView) => void;
};

/** 工具栏最右的「视图」按钮：点开选一个存好的筛选，选了非默认视图时右上角有个点 */
export function ViewMenu({ value, options, onChange }: ViewMenuProps) {
  const active = value !== "all";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label="视图"
          className={cn(
            "relative ml-auto size-9 rounded-lg shadow-none data-[state=open]:bg-neutral-200/70 dark:data-[state=open]:bg-neutral-800",
            active &&
              "border-neutral-400 bg-neutral-200/70 dark:border-neutral-500 dark:bg-neutral-800"
          )}
          size="icon"
          title="视图"
          variant="outline"
        >
          <SlidersHorizontalIcon />
          {active && (
            <span
              aria-hidden="true"
              className="-top-1 -right-1 absolute size-3 rounded-full border-2 border-background bg-primary"
            />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[220px] rounded-[10px] p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
        sideOffset={6}
      >
        <DropdownMenuLabel className="px-2 pt-1.5 pb-1 font-normal text-muted-foreground text-xs">
          视图
        </DropdownMenuLabel>
        {options.map((option) => {
          const selected = option.key === value;
          return (
            <DropdownMenuItem
              aria-checked={selected}
              className={cn(
                "h-9 gap-2.5 rounded-md px-2",
                selected && "font-medium"
              )}
              key={option.key}
              onSelect={() => onChange(option.key)}
              role="menuitemradio"
            >
              <span className="flex-1">{option.label}</span>
              <span className="font-normal text-muted-foreground text-xs">
                {option.count} 个
              </span>
              <CheckIcon
                aria-hidden="true"
                className={cn(
                  "size-[15px] text-foreground",
                  !selected && "invisible"
                )}
              />
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
