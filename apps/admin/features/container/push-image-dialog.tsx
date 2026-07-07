"use client";

import type { ActionResult } from "@36node/next-form";
import { Form, FormControl, SubmitButton } from "@36node/next-form";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  Progress,
  useControl,
} from "@repo/ui";
import { LoaderCircleIcon } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { FormUploader } from "@/components/form-uploader";
import { createPushImageTaskAction } from "./action";
import { pushImageSchema } from "./schema";
import { ProjectSelect } from "./select";

const TaskStatus = {
  PENDING: "PENDING",
  RUNNING: "RUNNING",
  SUCCEEDED: "SUCCEEDED",
  ERROR: "ERROR",
} as const;

const TERMINAL_STATUSES = new Set<string>([
  TaskStatus.SUCCEEDED,
  TaskStatus.ERROR,
]);

function getStatusLabel(status: string | null): string | null {
  if (status === TaskStatus.PENDING) {
    return "任务等待中...";
  }
  if (status === TaskStatus.RUNNING) {
    return "正在推送镜像，请稍候...";
  }
  if (status === TaskStatus.SUCCEEDED) {
    return "推送完成！";
  }
  return null;
}

const defaultValue = {
  imageName: "",
  tag: "",
  fileName: "",
};

type PushImageDialogProps = {
  projectName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSuccess?: () => void;
  maxSize?: string;
  children?: ReactNode;
};

export function PushImageDialog({
  projectName = "",
  open: controlledOpen,
  onOpenChange,
  onSuccess,
  maxSize,
  children,
}: PushImageDialogProps) {
  const [open, setOpen] = useControl(false, controlledOpen, onOpenChange);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [taskStatus, setTaskStatus] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [hasError, setHasError] = useState(false);

  const sourceRef = useRef<EventSource | null>(null);
  const logScrollRef = useRef<HTMLPreElement>(null);
  const progressRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const isPolling = !!taskId && !TERMINAL_STATUSES.has(taskStatus ?? "");
  const formDisabled = isPolling || taskStatus === TaskStatus.SUCCEEDED;

  const clearProgress = useCallback(() => {
    if (progressRef.current !== null) {
      clearInterval(progressRef.current);
      progressRef.current = null;
    }
  }, []);

  // 进度条动画
  useEffect(() => {
    if (!isPolling) {
      clearProgress();
      return;
    }

    progressRef.current = setInterval(() => {
      setProgress((prev) => {
        // < 75%: 快速推进，约 10s 到达；>= 75%: 极慢爬行，为后端留余量；上限 95%
        const factor = prev < 75 ? 0.14 : 0.018;
        // 保留整数
        return Math.floor(
          Math.min(
            95,
            Math.round((prev + Math.max(0.1, (95 - prev) * factor)) * 10) / 10
          )
        );
      });
    }, 1000);

    return clearProgress;
  }, [isPolling, clearProgress]);

  // 自动滚底
  useEffect(() => {
    if (logScrollRef.current) {
      logScrollRef.current.scrollTop = logScrollRef.current.scrollHeight;
    }
  });

  // 处理终态
  useEffect(() => {
    if (taskStatus === TaskStatus.SUCCEEDED) {
      setProgress(100);
      clearProgress();
      toast.success("镜像推送成功");
      sourceRef.current?.close();
      sourceRef.current = null;
      onSuccessRef.current?.();
    }
    if (taskStatus === TaskStatus.ERROR) {
      clearProgress();
      toast.error("镜像推送失败");
      sourceRef.current?.close();
      sourceRef.current = null;
    }
  }, [taskStatus, clearProgress]);

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      clearProgress();
      sourceRef.current?.close();
      sourceRef.current = null;
      setTaskId(null);
      setTaskStatus(null);
      setProgress(0);
      setLogLines([]);
      setHasError(false);
    }
    setOpen(newOpen);
  };

  const handleSuccess = (
    result: ActionResult,
    ctx?: { form?: { getValues: () => Record<string, string> } }
  ) => {
    if (!result.success) {
      return;
    }
    const task = result.data as { id: string; status: string };
    const encodedImageName = encodeURIComponent(
      ctx?.form?.getValues?.().imageName ?? ""
    );
    setTaskId(task.id);
    setTaskStatus(task.status);
    setProgress(5);
    setLogLines([]);
    setHasError(false);

    const url = `/api/resources/container-registries/projects/${projectName}/images/${encodedImageName}/tasks/${task.id}/logs`;
    const source = new EventSource(url);
    sourceRef.current = source;

    source.addEventListener("status", (event) => {
      try {
        const { status: nextStatus } = JSON.parse(event.data) as {
          status: string;
        };
        setTaskStatus(nextStatus);
      } catch {
        // Ignore malformed status events.
      }
    });

    source.addEventListener("log", (event) => {
      setLogLines((prev) => [...prev, event.data]);
    });

    source.addEventListener("done", (event) => {
      try {
        const { status: nextStatus } = JSON.parse(event.data) as {
          status: string;
        };
        setTaskStatus(nextStatus);
      } catch {
        // Ignore malformed done events.
      }
      source.close();
      sourceRef.current = null;
      setProgress(100);
    });

    source.addEventListener("error", () => {
      if (source.readyState === EventSource.CLOSED) {
        setHasError(true);
      }
      source.close();
      sourceRef.current = null;
    });
  };

  const handleFail = (result: {
    success: boolean;
    error?: { message: string; code: string };
  }) => {
    toast.error(result.error?.message ?? "操作失败");
  };

  const statusLabel = getStatusLabel(taskStatus);

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent
        className="sm:max-w-xl"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="mb-4 gap-1.5">
          <DialogTitle>推送镜像</DialogTitle>
          <DialogDescription>
            可以向镜像的存储系统推送指定版本镜像，若镜像名存在则推送指定版本，若镜像名和版本都存在则替换
          </DialogDescription>
        </DialogHeader>
        <Form
          action={createPushImageTaskAction}
          className="gap-4"
          defaultValue={{
            ...defaultValue,
            projectName,
          }}
          onFail={handleFail}
          onSuccess={handleSuccess}
          requireMark="optional"
          schema={pushImageSchema}
        >
          <FormControl label="项目" name="projectName" required>
            <ProjectSelect disabled={formDisabled} />
          </FormControl>
          <FormControl label="名称" name="imageName" required>
            <Input disabled={formDisabled} placeholder="请输入镜像名" />
          </FormControl>
          <FormControl label="版本" name="tag" required>
            <Input disabled={formDisabled} placeholder="请输入版本号" />
          </FormControl>
          <FormControl
            handlerName="onChange"
            label="文件"
            name="fileName"
            required
            valueProp="value"
          >
            <FormUploader
              disabled={formDisabled}
              maxSize={maxSize}
              name="fileName"
              onUploadingChange={setIsUploading}
            />
          </FormControl>
          {progress > 0 && (
            <div className="space-y-1.5">
              <Progress
                className="h-2 transition-all duration-700"
                value={progress}
              />
              {statusLabel && (
                <p className="text-muted-foreground text-xs">
                  {statusLabel} {progress}%
                </p>
              )}
            </div>
          )}

          {!!taskId && (
            <div className="flex flex-col gap-2">
              <Label>推送日志</Label>
              <div className="rounded-lg border bg-card shadow-sm">
                <pre
                  className="scrollbar-custom max-h-[260px] min-h-[260px] overflow-y-auto whitespace-pre-wrap p-3 font-mono text-[12px] text-foreground leading-5 [overflow-wrap:anywhere] [scrollbar-gutter:stable]"
                  ref={logScrollRef}
                >
                  {(() => {
                    if (hasError) {
                      return "无法获取日志，请稍后再试。";
                    }
                    return logLines.length > 0
                      ? logLines.join("\n")
                      : "任务等待中...";
                  })()}
                </pre>
              </div>
            </div>
          )}

          <DialogFooter className="mt-4 gap-4">
            {taskStatus === TaskStatus.SUCCEEDED ? (
              <Button onClick={() => handleOpenChange(false)} type="button">
                关 闭
              </Button>
            ) : (
              <>
                <Button
                  onClick={() => handleOpenChange(false)}
                  type="button"
                  variant="outline"
                >
                  取 消
                </Button>
                <SubmitButton disabled={isPolling || isUploading}>
                  {isUploading ? (
                    <LoaderCircleIcon className="h-4 w-4 animate-spin" />
                  ) : (
                    "确 定"
                  )}
                </SubmitButton>
              </>
            )}
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
