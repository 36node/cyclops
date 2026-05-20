"use client";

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
import { createPushImageTaskAction, getPushImageTaskAction } from "./action";
import { pushImageSchema } from "./schema";
import { ProjectSelect } from "./select";

const POLL_INTERVAL_MS = 1000;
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
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const isPolling = !!taskId && !TERMINAL_STATUSES.has(taskStatus ?? "");

  const stopPolling = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // 启动轮询
  useEffect(() => {
    if (!taskId) {
      return;
    }
    setProgress(5);
    intervalRef.current = setInterval(async () => {
      setProgress((prev) => {
        // < 75%: 快速推进，约 10s 到达；>= 75%: 极慢爬行，为后端留余量；上限 95%
        const factor = prev < 75 ? 0.14 : 0.018;
        // 结果保留一位小数
        return Math.min(
          95,
          Math.round((prev + Math.max(0.1, (95 - prev) * factor)) * 10) / 10
        );
      });
      const result = await getPushImageTaskAction(taskId);
      if (!(result.success && result.data)) {
        return;
      }
      setTaskStatus(result.data.status);
    }, POLL_INTERVAL_MS);
    return stopPolling;
  }, [taskId, stopPolling]);

  // 处理终态
  useEffect(() => {
    if (taskStatus === TaskStatus.SUCCEEDED) {
      setProgress(100);
      toast.success("镜像推送成功");
      stopPolling();
      onSuccessRef.current?.();
      // 延迟关闭，让用户看到 100% 进度条
      const timer = setTimeout(() => {
        setTaskId(null);
        setTaskStatus(null);
        setProgress(0);
        setOpen(false);
      }, 800);
      return () => clearTimeout(timer);
    }
    if (taskStatus === TaskStatus.ERROR) {
      toast.error("镜像推送失败");
      stopPolling();
      setTaskId(null);
      setTaskStatus(null);
      setProgress(0);
    }
  }, [taskStatus, stopPolling, setOpen]);

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      stopPolling();
      setTaskId(null);
      setTaskStatus(null);
      setProgress(0);
    }
    setOpen(newOpen);
  };

  const handleSuccess = (result: { success: boolean; data?: unknown }) => {
    if (!result.success) {
      return;
    }
    const task = result.data as { id: string; status: string };
    setTaskId(task.id);
    setTaskStatus(task.status);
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
        className="sm:max-w-md"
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
            <ProjectSelect />
          </FormControl>
          <FormControl label="名称" name="imageName" required>
            <Input placeholder="请输入镜像名" />
          </FormControl>
          <FormControl label="版本" name="tag" required>
            <Input placeholder="请输入版本号" />
          </FormControl>
          <FormControl
            handlerName="onChange"
            label="文件"
            name="fileName"
            required
            valueProp="value"
          >
            <FormUploader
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
          <DialogFooter className="mt-4 gap-4">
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
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
