"use client";

import {
  Badge,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@repo/ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useDeployLogsController } from "./application-deploy-logs-controller";

type TaskStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "ERROR";

const STATUS_LABEL: Record<TaskStatus, string> = {
  ERROR: "失败",
  PENDING: "部署中",
  RUNNING: "部署中",
  SUCCEEDED: "成功",
};

const STATUS_BADGE_BASE =
  "rounded-md px-2.5 py-0.5 font-semibold text-[12px] text-white leading-4";

const STATUS_CLASS: Record<TaskStatus, string> = {
  ERROR: `${STATUS_BADGE_BASE} bg-destructive hover:bg-destructive`,
  PENDING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  RUNNING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  SUCCEEDED: `${STATUS_BADGE_BASE} bg-lime-500 hover:bg-lime-500`,
};

function shortenTaskId(taskId: string): string {
  return taskId.slice(-6).toUpperCase();
}

export function ApplicationDeployLogsDialog({
  appId,
  applicationName,
}: {
  appId: string;
  applicationName: string;
}) {
  const { close, state } = useDeployLogsController();
  const router = useRouter();
  const open = state.open;
  const taskId = state.open ? state.taskId : null;

  const [status, setStatus] = useState<TaskStatus | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [hasError, setHasError] = useState(false);
  const scrollRef = useRef<HTMLPreElement>(null);
  const lineCount = lines.length;

  useEffect(() => {
    if (!open) {
      setStatus(null);
      setLines([]);
      setHasError(false);
    }
  }, [open]);

  useEffect(() => {
    if (!(open && taskId)) {
      return;
    }

    setStatus(null);
    setLines([]);
    setHasError(false);

    const source = new EventSource(
      `/api/applications/${appId}/tasks/${taskId}/logs`
    );

    const handleStatus = (event: MessageEvent) => {
      try {
        const { status: nextStatus } = JSON.parse(event.data) as {
          status: TaskStatus;
        };
        setStatus(nextStatus);
      } catch {
        // Ignore malformed status events from interrupted streams.
      }
    };

    source.addEventListener("status", handleStatus);
    source.addEventListener("done", (event) => {
      handleStatus(event as MessageEvent);
      source.close();
      // 终态到达时同步外层页面，避免与 30s AutoRefresh 之间的状态差。
      router.refresh();
    });
    source.addEventListener("log", (event) => {
      setLines((previous) => [...previous, (event as MessageEvent).data]);
    });
    source.addEventListener("error", (event) => {
      const messageEvent = event as MessageEvent;
      const hasStructuredPayload =
        typeof messageEvent.data === "string" && messageEvent.data.length > 0;

      if (hasStructuredPayload) {
        setHasError(true);
        source.close();
        return;
      }

      if (source.readyState === EventSource.CLOSED) {
        setHasError(true);
      }
    });

    return () => {
      source.close();
    };
  }, [open, taskId, appId, router]);

  useEffect(() => {
    if (lineCount === 0) {
      return;
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lineCount]);

  let logContent = lines.join("\n");
  if (hasError) {
    logContent = "无法获取日志，请稍后再试。";
  } else if (lineCount === 0) {
    logContent = status === null ? "正在连接..." : "暂无日志输出";
  }

  return (
    <Dialog onOpenChange={(value) => !value && close()} open={open}>
      <DialogContent className="gap-2 p-6 sm:max-w-[852px]">
        <DialogHeader className="gap-5">
          <DialogTitle className="font-semibold text-[18px] leading-7">
            {applicationName} 应用部署：Task{" "}
            {taskId ? `#${shortenTaskId(taskId)}` : ""}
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
