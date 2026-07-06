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
import { useEffect, useRef } from "react";

export type MockTaskStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "ERROR";

export type TaskAction = "deploy" | "uninstall";

export type MockTaskRecord = {
  taskId: string;
  status: MockTaskStatus;
  lines: string[];
};

const ACTION_TITLE: Record<TaskAction, string> = {
  deploy: "应用部署",
  uninstall: "应用卸载",
};

const ACTION_FILTER_LABEL: Record<TaskAction, string> = {
  deploy: "部署",
  uninstall: "卸载",
};

const RUNNING_LABEL: Record<TaskAction, string> = {
  deploy: "部署中",
  uninstall: "卸载中",
};

const STATUS_BADGE_BASE =
  "rounded-md px-2.5 py-0.5 font-semibold text-[12px] text-white leading-4";

const STATUS_CLASS: Record<MockTaskStatus, string> = {
  ERROR: `${STATUS_BADGE_BASE} bg-destructive hover:bg-destructive`,
  PENDING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  RUNNING: `${STATUS_BADGE_BASE} bg-zinc-500 hover:bg-zinc-500`,
  SUCCEEDED: `${STATUS_BADGE_BASE} bg-lime-500 hover:bg-lime-500`,
};

function getStatusLabel(action: TaskAction, status: MockTaskStatus): string {
  if (status === "SUCCEEDED") {
    return "成功";
  }
  if (status === "ERROR") {
    return "失败";
  }
  return RUNNING_LABEL[action];
}

export function ApplicationTaskLogsDialog({
  action,
  applicationName,
  onActionChange,
  onOpenChange,
  open,
  tasks,
}: {
  action: TaskAction;
  applicationName: string;
  onActionChange: (action: TaskAction) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  tasks: Record<TaskAction, MockTaskRecord | null>;
}) {
  const scrollRef = useRef<HTMLPreElement>(null);
  const task = tasks[action];
  const lineCount = task?.lines.length ?? 0;

  useEffect(() => {
    if (lineCount === 0) {
      return;
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lineCount]);

  let logContent = "暂无日志记录";
  if (task) {
    logContent = task.lines.length > 0 ? task.lines.join("\n") : "正在连接...";
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="gap-2 p-6 sm:max-w-[852px]">
        <DialogHeader className="gap-5">
          <DialogTitle className="font-semibold text-[18px] leading-7">
            {applicationName} {ACTION_TITLE[action]}：Task{" "}
            {task ? `#${task.taskId}` : ""}
          </DialogTitle>
          <div className="flex items-center gap-3">
            <Select
              onValueChange={(value) => onActionChange(value as TaskAction)}
              value={action}
            >
              <SelectTrigger aria-label="筛选操作类型" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ACTION_FILTER_LABEL) as TaskAction[]).map(
                  (option) => (
                    <SelectItem key={option} value={option}>
                      {ACTION_FILTER_LABEL[option]}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
            {task && (
              <Badge className={STATUS_CLASS[task.status]}>
                {getStatusLabel(action, task.status)}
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
