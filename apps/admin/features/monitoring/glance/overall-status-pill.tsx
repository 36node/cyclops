import { cn } from "@repo/ui/lib/utils";

import type { OverallStatus } from "./types";

const statusConfig = {
  error: {
    className: "border-destructive text-destructive",
    label: "error",
  },
  healthy: {
    className: "border-success text-success",
    label: "healthy",
  },
  warning: {
    className: "border-warning text-warning",
    label: "warning",
  },
} satisfies Record<OverallStatus, { className: string; label: string }>;

export function OverallStatusPill({ status }: { status: OverallStatus }) {
  const config = statusConfig[status];

  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center justify-center rounded-md border px-2.5 py-0.5 font-semibold text-xs leading-4",
        config.className
      )}
    >
      {config.label}
    </span>
  );
}
