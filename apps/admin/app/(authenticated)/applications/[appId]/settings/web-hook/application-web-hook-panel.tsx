"use client";

import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  toast,
} from "@repo/ui";
import { CopyIcon, TriangleAlertIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { regenerateApplicationWebHookAction } from "./action";

type Props = {
  readonly appId: string;
  readonly postUrl: string;
};

export function ApplicationWebHookPanel({ appId, postUrl }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [displayUrl, setDisplayUrl] = useState(postUrl);

  useEffect(() => setDisplayUrl(postUrl), [postUrl]);

  async function copyPostUrl() {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(displayUrl);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = displayUrl;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      toast.success("Post 地址已复制");
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  }

  function regenerate() {
    setError(null);
    startTransition(async () => {
      const result = await regenerateApplicationWebHookAction({ appId });
      if (result.success) {
        toast.success("web-hook 已重新生成");
        setConfirmOpen(false);
        router.refresh();
        return;
      }
      setError(result.error.message);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <Alert
          className="border-destructive text-destructive"
          variant="destructive"
        >
          <TriangleAlertIcon className="size-4" />
          <AlertTitle>重新生成 web-hook 失败</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Label className="font-medium text-foreground text-sm leading-5">
            Post地址
          </Label>
          <Button
            aria-label="复制 Post 地址"
            className="size-4 text-muted-foreground"
            disabled={isPending}
            onClick={copyPostUrl}
            size="icon"
            type="button"
            variant="ghost"
          >
            <CopyIcon className="size-4" />
          </Button>
        </div>
        <div className="flex items-center gap-4">
          <div className="max-w-[1016px] flex-1">
            <Input
              className="h-9 bg-card text-muted-foreground"
              onFocus={(event) => event.currentTarget.select()}
              readOnly
              value={displayUrl}
            />
          </div>
          <AlertDialog onOpenChange={setConfirmOpen} open={confirmOpen}>
            <AlertDialogTrigger asChild>
              <Button disabled={isPending} type="button">
                {isPending ? "生成中..." : "重新生成"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>确认重新生成 web-hook？</AlertDialogTitle>
                <AlertDialogDescription>
                  重新生成后，<strong>当前 Post 地址会立即失效</strong>
                  ，使用旧地址的外部集成将收到 404。请确认所有调用方已知晓。
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isPending}>取消</AlertDialogCancel>
                <AlertDialogAction disabled={isPending} onClick={regenerate}>
                  {isPending ? "生成中..." : "确认重新生成"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        <p className="text-muted-foreground text-sm leading-5">
          按照指定规则生成的web-hook地址字符串，通过这个接口可以触发应用重新部署
        </p>
      </div>

      <Card className="border border-border bg-card shadow-sm">
        <CardHeader>
          <CardTitle className="font-semibold text-base leading-6">
            使用说明
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <UsageBlock
            caption="1. 触发部署（POST 请求体可选）"
            code={`curl -X POST "${displayUrl}" \\
  -H "Content-Type: application/json" \\
  -d '{ "overrides": { "cronjob_schedule": "*/5 * * * *" } }'`}
          />
          <UsageBlock
            caption="2. 成功响应（HTTP 202）"
            code={`{
  "task": { "id": "<task-id>", "status": "PENDING" },
  "getStatusUrl": "${displayUrl}/tasks/<task-id>",
  "getLogsUrl": "${displayUrl}/tasks/<task-id>/logs"
}`}
          />
          <UsageBlock
            caption="3. 查询任务状态"
            code={`curl "${displayUrl}/tasks/<task-id>"`}
          />
          <UsageBlock
            caption="4. SSE 实时拉取部署日志"
            code={`curl -N "${displayUrl}/tasks/<task-id>/logs"`}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function UsageBlock({ caption, code }: { caption: string; code: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-medium text-foreground text-sm leading-5">
        {caption}
      </span>
      <pre className="overflow-x-auto whitespace-pre rounded-md border border-border bg-secondary p-3 font-mono text-foreground text-xs leading-5">
        <code>{code}</code>
      </pre>
    </div>
  );
}
