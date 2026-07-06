"use client";

import {
  Badge,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@repo/ui";
import { useEffect, useRef } from "react";

export type MockTaskStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "ERROR";

const STATUS_LABEL: Record<MockTaskStatus, string> = {
  ERROR: "失败",
  PENDING: "部署中",
  RUNNING: "部署中",
  SUCCEEDED: "成功",
};

const STATUS_BADGE_BASE =
  "rounded-md px-2.5 py-0.5 font-semibold text-[12px] text-white leading-4";

const STATUS_CLASS: Record<MockTaskStatus, string> = {
  ERROR: `${STATUS_BADGE_BASE} bg-destructive hover:bg-destructive`,
  PENDING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  RUNNING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  SUCCEEDED: `${STATUS_BADGE_BASE} bg-lime-500 hover:bg-lime-500`,
};

export function ApplicationDeployLogsDialog({
  applicationName,
  lines,
  onOpenChange,
  open,
  status,
  taskId,
}: {
  applicationName: string;
  lines: string[];
  onOpenChange: (open: boolean) => void;
  open: boolean;
  status: MockTaskStatus | null;
  taskId: string | null;
}) {
  const scrollRef = useRef<HTMLPreElement>(null);
  const lineCount = lines.length;

  useEffect(() => {
    if (lineCount === 0) {
      return;
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lineCount]);

  let logContent = lines.join("\n");
  if (lineCount === 0) {
    logContent = status === null ? "正在连接..." : "暂无日志输出";
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="gap-2 p-6 sm:max-w-[852px]">
        <DialogHeader className="gap-5">
          <DialogTitle className="font-semibold text-[18px] leading-7">
            {applicationName} 应用部署：Task {taskId ? `#${taskId}` : ""}
          </DialogTitle>
          {status && (
            <div>
              <Badge className={STATUS_CLASS[status]}>
                {STATUS_LABEL[status]}
              </Badge>
            </div>
          )}
        </DialogHeader>

        <div className="rounded-lg border bg-card shadow-sm">
          <pre
            className="scrollbar-custom max-h-[450px] min-h-[450px] overflow-x-auto overflow-y-auto whitespace-pre-wrap p-4 font-mono text-[14px] text-foreground leading-5"
            ref={scrollRef}
          >
            {logContent}
          </pre>
        </div>
      </DialogContent>
    </Dialog>
  );
}
