"use client";

import {
  Badge,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type {
  ApplicationOperationLogTasks,
  ApplicationPlaybookAction,
} from "@/features/application";
import { useDeployLogsController } from "./application-deploy-logs-controller";

type TaskStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "ERROR";

const ACTION_TITLE: Record<ApplicationPlaybookAction, string> = {
  deploy: "应用部署",
  uninstall: "应用卸载",
};

const ACTION_FILTER_LABEL: Record<ApplicationPlaybookAction, string> = {
  deploy: "部署",
  uninstall: "卸载",
};

const STATUS_BADGE_BASE =
  "rounded-md px-2.5 py-0.5 font-semibold text-[12px] text-white leading-4";

const STATUS_CLASS: Record<TaskStatus, string> = {
  ERROR: `${STATUS_BADGE_BASE} bg-destructive hover:bg-destructive`,
  PENDING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  RUNNING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  SUCCEEDED: `${STATUS_BADGE_BASE} bg-lime-500 hover:bg-lime-500`,
};

function formatTaskId(taskId: string): string {
  return taskId.slice(0, 8).toUpperCase();
}

function getStatusLabel(status: TaskStatus): string {
  if (status === "SUCCEEDED") {
    return "成功";
  }
  if (status === "ERROR") {
    return "失败";
  }
  return "运行中";
}

export function ApplicationDeployLogsDialog({
  appId,
  applicationName,
  latestTasks,
}: {
  appId: string;
  applicationName: string;
  latestTasks: ApplicationOperationLogTasks;
}) {
  const { close, setAction, state } = useDeployLogsController();
  const router = useRouter();
  const open = state.open;
  const action = state.action;
  const taskId = state.taskIds[action] ?? latestTasks[action]?.id ?? null;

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
    if (!open) {
      return;
    }

    setStatus(null);
    setLines([]);
    setHasError(false);

    if (!taskId) {
      return;
    }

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
  } else if (!taskId) {
    logContent = "暂无日志记录";
  } else if (lineCount === 0) {
    logContent = status === null ? "正在连接..." : "暂无日志输出";
  }

  return (
    <Dialog onOpenChange={(value) => !value && close()} open={open}>
      <DialogContent className="gap-2 p-6 sm:max-w-[852px]">
        <DialogHeader className="gap-5">
          <DialogTitle className="break-all font-semibold text-[18px] leading-7">
            {applicationName} {ACTION_TITLE[action]}
            {taskId ? `：Task #${formatTaskId(taskId)}` : ""}
          </DialogTitle>
          <div className="flex items-center gap-3">
            <Select
              onValueChange={(value) =>
                setAction(value as ApplicationPlaybookAction)
              }
              value={action}
            >
              <SelectTrigger aria-label="筛选操作类型" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(
                  Object.keys(
                    ACTION_FILTER_LABEL
                  ) as ApplicationPlaybookAction[]
                ).map((option) => (
                  <SelectItem key={option} value={option}>
                    {ACTION_FILTER_LABEL[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {status && (
              <Badge className={STATUS_CLASS[status]}>
                {getStatusLabel(status)}
              </Badge>
            )}
          </div>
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
