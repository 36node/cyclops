import { cn } from "@repo/ui/lib/utils";

import type { NodeStatus } from "./types";

export const nodeStatusConfig = {
  NOT_READY: {
    dotClassName: "bg-destructive",
    label: "未就绪",
  },
  RUNNING: {
    dotClassName: "bg-emerald-500",
    label: "运行中",
  },
  UNKNOWN: {
    dotClassName: "bg-amber-500",
    label: "未知",
  },
} satisfies Record<NodeStatus, { dotClassName: string; label: string }>;

export function NodeStatusDot({
  className,
  status,
}: {
  className?: string;
  status: NodeStatus;
}) {
  return (
    <span
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        nodeStatusConfig[status].dotClassName,
        className
      )}
    />
  );
}

export function NodeStatusBadge({ status }: { status: NodeStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-foreground text-sm">
      <NodeStatusDot status={status} />
      {nodeStatusConfig[status].label}
    </span>
  );
}
