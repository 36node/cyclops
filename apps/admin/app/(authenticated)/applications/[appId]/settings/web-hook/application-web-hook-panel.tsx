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
import { useState, useTransition } from "react";

import { regenerateApplicationWebHookAction } from "./action";

const DEPLOY_PATH_SUFFIX = /\/deploy$/;

type Props = {
  readonly appId: string;
  readonly deployUrl: string;
  readonly uninstallUrl: string;
};

async function copyToClipboard(value: string, successMessage: string) {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(value);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    toast.success(successMessage);
  } catch {
    toast.error("复制失败，请手动选中复制");
  }
}

export function ApplicationWebHookPanel({
  appId,
  deployUrl,
  uninstallUrl,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const hookBaseUrl = deployUrl.replace(DEPLOY_PATH_SUFFIX, "");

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

      <div className="flex flex-col gap-4">
        <WebHookUrlRow
          description="通过 POST 请求这个地址可以触发应用部署（初次部署或重新部署）"
          disabled={isPending}
          label="部署地址"
          url={deployUrl}
        />
        <WebHookUrlRow
          description="通过 POST 请求这个地址可以触发应用卸载（复用最后一次部署的变量）"
          disabled={isPending}
          label="卸载地址"
          url={uninstallUrl}
        />
        <div className="flex items-center gap-4">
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
                  重新生成后，<strong>当前部署地址和卸载地址会同时失效</strong>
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
          <p className="text-muted-foreground text-sm leading-5">
            两个地址共用同一 token，重新生成后同时失效
          </p>
        </div>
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
            code={`curl -X POST "${deployUrl}" \\
  -H "Content-Type: application/json" \\
  -d '{ "overrides": { "cronjob_schedule": "*/5 * * * *" } }'`}
          />
          <UsageBlock
            caption="2. 触发卸载（POST 请求体必须为空或 {}）"
            code={`curl -X POST "${uninstallUrl}"`}
          />
          <UsageBlock
            caption="3. 成功响应（HTTP 202）"
            code={`{
  "task": { "id": "<task-id>", "status": "PENDING" },
  "getStatusUrl": "${hookBaseUrl}/tasks/<task-id>",
  "getLogsUrl": "${hookBaseUrl}/tasks/<task-id>/logs"
}`}
          />
          <UsageBlock
            caption="4. 查询任务状态"
            code={`curl "${hookBaseUrl}/tasks/<task-id>"`}
          />
          <UsageBlock
            caption="5. SSE 实时拉取任务日志"
            code={`curl -N "${hookBaseUrl}/tasks/<task-id>/logs"`}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function WebHookUrlRow({
  description,
  disabled,
  label,
  url,
}: {
  description: string;
  disabled: boolean;
  label: string;
  url: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Label className="font-medium text-foreground text-sm leading-5">
          {label}
        </Label>
        <Button
          aria-label={`复制${label}`}
          className="size-4 text-muted-foreground"
          disabled={disabled}
          onClick={() => copyToClipboard(url, `${label}已复制`)}
          size="icon"
          type="button"
          variant="ghost"
        >
          <CopyIcon className="size-4" />
        </Button>
      </div>
      <div className="max-w-[1016px]">
        <Input
          className="h-9 bg-card text-muted-foreground"
          onFocus={(event) => event.currentTarget.select()}
          readOnly
          value={url}
        />
      </div>
      <p className="text-muted-foreground text-sm leading-5">{description}</p>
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
