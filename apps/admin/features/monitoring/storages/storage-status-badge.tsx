import { cn } from "@repo/ui/lib/utils";

import type { StorageNodeStatus } from "./types";

export const storageNodeStatusConfig = {
  ERROR: {
    dotClassName: "bg-destructive",
    label: "错误",
  },
  NORMAL: {
    dotClassName: "bg-emerald-500",
    label: "正常",
  },
  WARNING: {
    dotClassName: "bg-amber-500",
    label: "警告",
  },
} satisfies Record<StorageNodeStatus, { dotClassName: string; label: string }>;

export function StorageNodeStatusDot({
  className,
  status,
}: {
  className?: string;
  status: StorageNodeStatus;
}) {
  return (
    <span
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        storageNodeStatusConfig[status].dotClassName,
        className
      )}
    />
  );
}

export function StorageNodeStatusBadge({
  status,
}: {
  status: StorageNodeStatus;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-foreground text-sm">
      <StorageNodeStatusDot status={status} />
      {storageNodeStatusConfig[status].label}
    </span>
  );
}
