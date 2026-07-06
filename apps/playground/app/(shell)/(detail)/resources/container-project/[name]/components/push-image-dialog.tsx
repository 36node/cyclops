"use client";

import {
  Button,
  CustomSelect,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Progress,
  toast,
} from "@repo/ui";
import { LoaderCircleIcon, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { buildPushImageLogLines, projects } from "@/lib/fixtures";

const MOCK_UPLOAD_DELAY_MS = 900;
const MOCK_RUNNING_AFTER_MS = 1200;
const LOG_LINE_INTERVAL_MS = 160;

type TaskStatus = "PENDING" | "RUNNING" | "SUCCEEDED";

function getStatusLabel(status: TaskStatus | null): string | null {
  if (status === "PENDING") {
    return "任务等待中...";
  }
  if (status === "RUNNING") {
    return "正在推送镜像，请稍候...";
  }
  if (status === "SUCCEEDED") {
    return "推送完成！";
  }
  return null;
}

const projectOptions = projects
  .filter((project) => project.type === "Project")
  .map((project) => ({
    key: project.name,
    label: project.name,
    value: project.name,
  }));

type PushImageDialogProps = {
  projectName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPushed: (projectName: string, imageName: string, tag: string) => void;
};

export function PushImageDialog({
  projectName,
  open,
  onOpenChange,
  onPushed,
}: PushImageDialogProps) {
  const [project, setProject] = useState<string | null>(projectName);
  const [imageName, setImageName] = useState("");
  const [tag, setTag] = useState("");
  const [fileName, setFileName] = useState("");
  const [uploading, setUploading] = useState(false);

  const [taskStatus, setTaskStatus] = useState<TaskStatus | null>(null);
  const [progress, setProgress] = useState(0);
  const [logLines, setLogLines] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logScrollRef = useRef<HTMLPreElement>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const pushing = taskStatus !== null;
  const succeeded = taskStatus === "SUCCEEDED";
  const running = pushing && !succeeded;

  const clearTimers = useCallback(() => {
    for (const timer of timersRef.current) {
      clearTimeout(timer);
    }
    timersRef.current = [];
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // 卸载时清理模拟任务的定时器
  useEffect(() => clearTimers, [clearTimers]);

  // 打开时重置表单
  useEffect(() => {
    if (open) {
      setProject(projectName);
      setImageName("");
      setTag("");
      setFileName("");
      setUploading(false);
      setTaskStatus(null);
      setProgress(0);
      setLogLines([]);
    } else {
      clearTimers();
    }
  }, [open, projectName, clearTimers]);

  // 新日志到达时自动滚动到底部
  useEffect(() => {
    if (logLines.length === 0) {
      return;
    }
    if (logScrollRef.current) {
      logScrollRef.current.scrollTop = logScrollRef.current.scrollHeight;
    }
  }, [logLines.length]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    event.target.value = "";
    // 模拟上传过程
    setUploading(true);
    timersRef.current.push(
      setTimeout(() => {
        setUploading(false);
        setFileName(file.name);
      }, MOCK_UPLOAD_DELAY_MS)
    );
  }

  function handleSubmit() {
    if (!(project && imageName.trim() && tag.trim() && fileName)) {
      toast.error("请填写完整的项目、名称、版本和文件");
      return;
    }

    const lines = buildPushImageLogLines({
      fileName,
      imageName: imageName.trim(),
      projectName: project,
      tag: tag.trim(),
    });

    // 模拟推送任务：PENDING -> RUNNING（流式输出日志）-> SUCCEEDED
    setTaskStatus("PENDING");
    setProgress(5);
    setLogLines([]);

    timersRef.current.push(
      setTimeout(() => {
        setTaskStatus("RUNNING");

        let cursor = 0;
        intervalRef.current = setInterval(() => {
          cursor += 1;
          setLogLines(lines.slice(0, cursor));
          setProgress(
            Math.min(99, 5 + Math.round((cursor / lines.length) * 94))
          );

          if (cursor < lines.length) {
            return;
          }
          clearTimers();
          setTaskStatus("SUCCEEDED");
          setProgress(100);
          toast.success("镜像推送成功");
          // 完成后不自动关闭，保留日志供用户查看
          onPushed(project, imageName.trim(), tag.trim());
        }, LOG_LINE_INTERVAL_MS);
      }, MOCK_RUNNING_AFTER_MS)
    );
  }

  const statusLabel = getStatusLabel(taskStatus);

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="sm:max-w-xl"
        onInteractOutside={(e) => {
          // 任务进行中禁止点击外部关闭，完成后允许
          if (running) {
            e.preventDefault();
          }
        }}
      >
        <DialogHeader className="mb-4 gap-1.5">
          <DialogTitle>推送镜像</DialogTitle>
          <DialogDescription>
            可以向镜像的存储系统推送指定版本镜像，若镜像名存在则推送指定版本，若镜像名和版本都存在则替换
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>项目</Label>
            <CustomSelect
              disabled={pushing}
              onChange={setProject}
              options={projectOptions}
              placeholder="请选择项目"
              value={project}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="push-image-name">名称</Label>
            <Input
              disabled={pushing}
              id="push-image-name"
              onChange={(e) => setImageName(e.target.value)}
              placeholder="请输入镜像名"
              value={imageName}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="push-image-tag">版本</Label>
            <Input
              disabled={pushing}
              id="push-image-tag"
              onChange={(e) => setTag(e.target.value)}
              placeholder="请输入版本号"
              value={tag}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label>文件</Label>
            <div className="flex flex-col gap-1.5">
              <button
                className={cn(
                  "flex h-9 w-full select-none items-center rounded-md border border-input bg-transparent px-3 text-muted-foreground text-sm shadow-xs",
                  fileName || uploading || pushing
                    ? "cursor-not-allowed bg-muted opacity-50"
                    : "cursor-pointer hover:bg-accent"
                )}
                disabled={!!fileName || uploading || pushing}
                onClick={() => fileInputRef.current?.click()}
                type="button"
              >
                {uploading ? "上传中..." : "选择文件..."}
              </button>
              <input
                accept=".tar,.tar.gz,.tgz"
                className="hidden"
                onChange={handleFileChange}
                ref={fileInputRef}
                type="file"
              />
              {fileName && (
                <div className="flex items-center gap-1 px-1 text-sm">
                  <span className="truncate text-foreground">{fileName}</span>
                  <button
                    className="shrink-0 text-destructive hover:text-destructive/80"
                    disabled={pushing}
                    onClick={() => setFileName("")}
                    type="button"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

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

          {pushing && (
            <div className="flex flex-col gap-2">
              <Label>推送日志</Label>
              <div className="rounded-lg border bg-card shadow-sm">
                <pre
                  className="scrollbar-custom max-h-[260px] min-h-[260px] overflow-y-auto whitespace-pre-wrap p-3 font-mono text-[12px] text-foreground leading-5 [overflow-wrap:anywhere] [scrollbar-gutter:stable]"
                  ref={logScrollRef}
                >
                  {logLines.length > 0 ? logLines.join("\n") : "任务等待中..."}
                </pre>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="mt-4 gap-4">
          {succeeded ? (
            <Button onClick={() => onOpenChange(false)} type="button">
              关 闭
            </Button>
          ) : (
            <>
              <Button
                onClick={() => onOpenChange(false)}
                type="button"
                variant="outline"
              >
                取 消
              </Button>
              <Button disabled={pushing || uploading} onClick={handleSubmit}>
                {uploading ? (
                  <LoaderCircleIcon className="h-4 w-4 animate-spin" />
                ) : (
                  "确 定"
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
