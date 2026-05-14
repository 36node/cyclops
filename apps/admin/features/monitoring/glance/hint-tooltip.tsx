"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui";
import { CircleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";

type HintTooltipProps = {
  hint: string;
  label: string;
};

export function HintTooltip({ hint, label }: HintTooltipProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <span aria-hidden className="inline-flex shrink-0 text-muted-foreground">
        <CircleAlertIcon className="size-4" />
      </span>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-label={label}
          className="inline-flex shrink-0 cursor-default text-muted-foreground"
          type="button"
        >
          <CircleAlertIcon className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{hint}</TooltipContent>
    </Tooltip>
  );
}
