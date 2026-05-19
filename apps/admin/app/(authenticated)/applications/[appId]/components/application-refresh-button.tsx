"use client";

import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui";
import { useRefresh } from "@repo/ui/hooks/use-refresh";
import { cn } from "@repo/ui/lib/utils";
import { RefreshCwIcon } from "lucide-react";

type ApplicationRefreshButtonProps = {
  className?: string;
};

export function ApplicationRefreshButton({
  className,
}: ApplicationRefreshButtonProps) {
  const { pending, refresh } = useRefresh();

  return (
    <Tooltip delayDuration={1500}>
      <TooltipTrigger asChild>
        <Button
          aria-label="刷新"
          className={cn("size-7", className)}
          disabled={pending}
          onClick={refresh}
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
