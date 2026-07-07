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
  Input,
  Label,
  toast,
} from "@repo/ui";
import { RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import type {
  ApplicationVariableField,
  ApplicationVariableOverrides,
  ApplicationVariablesDetail,
} from "@/features/application";
import {
  resetApplicationVariablesAndDeployAction,
  saveApplicationVariablesAndDeployAction,
} from "./action";
import { validateVariables } from "./helpers";

function initialOverrideValues(fields: ApplicationVariableField[]) {
  return Object.fromEntries(
    fields.map((field) => [field.key, field.defaultValue])
  );
}

function toOverrides(values: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, value.trim()])
  ) as ApplicationVariableOverrides;
}

export function ApplicationSettingsForm({
  detail,
}: {
  detail: ApplicationVariablesDetail;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [values, setValues] = useState(() =>
    initialOverrideValues(detail.variables)
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const panelClassName =
    "mt-2 flex min-h-0 flex-1 flex-col rounded-md border shadow-sm";

  function updateValue(key: string, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
    setFieldErrors((previous) => {
      const { [key]: _removed, ...nextErrors } = previous;
      return nextErrors;
    });
  }

  function handleSuccess(message: string, taskId: string) {
    toast.success(message);
    const search = new URLSearchParams({
      action: "deploy",
      "open-operation-logs": "1",
      "task-id": taskId,
    });
    router.push(`/applications/${detail.id}?${search.toString()}`);
  }

  function submitSave() {
    setError(null);
    const nextFieldErrors = validateVariables(detail.variables, values);
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) {
      return;
    }

    startTransition(async () => {
      const result = await saveApplicationVariablesAndDeployAction({
        appId: detail.id,
        overrides: toOverrides(values),
      });
      if (result.success) {
        handleSuccess("应用参数已保存，重新部署任务已提交", result.data.id);
        return;
      }
      setError(result.error.message);
    });
  }

  function submitReset() {
    startTransition(async () => {
      setError(null);
      const result = await resetApplicationVariablesAndDeployAction({
        appId: detail.id,
      });
      if (result.success) {
        handleSuccess("应用参数已重置，重新部署任务已提交", result.data.id);
        return;
      }
      setError(result.error.message);
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {error && (
        <Alert
          className="mb-6 border-destructive text-destructive"
          variant="destructive"
        >
          <TriangleAlertIcon className="size-4" />
          <AlertTitle>更新应用参数出错!</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="grid min-h-0 flex-1 gap-6 lg:grid-cols-2">
          <section className="flex min-h-0 flex-col">
            <Label className="font-medium text-sm leading-5">更新文件</Label>
            <div className={`${panelClassName} bg-card pr-0 pl-4`}>
              {detail.variables.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  当前应用暂无可开放变更的变量
                </p>
              ) : (
                <div className="scrollbar-custom -mx-1 -my-1 min-h-0 flex-1 space-y-4 overflow-auto px-1 py-5 pr-5">
                  {detail.variables.map((field) => (
                    <div className="space-y-2" key={field.key}>
                      <Label htmlFor={`application-variable-${field.key}`}>
                        {field.label}
                      </Label>
                      <Input
                        aria-invalid={Boolean(fieldErrors[field.key])}
                        className={
                          fieldErrors[field.key]
                            ? "border-destructive focus-visible:ring-destructive/20"
                            : undefined
                        }
                        disabled={isPending}
                        id={`application-variable-${field.key}`}
                        onValueChange={(value) => updateValue(field.key, value)}
                        value={values[field.key] ?? ""}
                      />
                      {fieldErrors[field.key] && (
                        <p className="text-destructive text-xs">
                          {fieldErrors[field.key]}
                        </p>
                      )}
                      <p className="text-muted-foreground text-xs">
                        {field.key}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="flex min-h-0 flex-col">
            <div className="flex items-center gap-2">
              <Label className="font-medium text-sm leading-5">当前变量</Label>
              <Button
                aria-label="刷新当前变量"
                className="size-4 text-muted-foreground"
                disabled={isPending}
                onClick={() => router.refresh()}
                size="icon"
                type="button"
                variant="ghost"
              >
                <RotateCcwIcon className="size-4" />
              </Button>
            </div>
            <div className={`${panelClassName} bg-muted pr-0 pl-4`}>
              {detail.variables.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  当前应用暂无可展示的变量
                </p>
              ) : (
                <div className="scrollbar-custom -mx-1 -my-1 min-h-0 flex-1 space-y-4 overflow-auto px-1 py-5 pr-5">
                  {detail.variables.map((field) => (
                    <div className="space-y-2" key={field.key}>
                      <Label
                        htmlFor={`current-application-variable-${field.key}`}
                      >
                        {field.label}
                      </Label>
                      <Input
                        aria-readonly="true"
                        className="cursor-not-allowed"
                        disabled
                        id={`current-application-variable-${field.key}`}
                        value={field.currentValue}
                      />
                      <p className="text-muted-foreground text-xs">
                        {field.key}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Button disabled={isPending} onClick={submitSave} type="button">
            {isPending ? "提交中..." : "保存并部署"}
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button disabled={isPending} type="button" variant="outline">
                重置并部署
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  是否重置当前变量为原始变量？
                </AlertDialogTitle>
                <AlertDialogDescription>
                  重置后会使用默认配置变量重新部署应用，并返回服务列表页。
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isPending}>取消</AlertDialogCancel>
                <AlertDialogAction disabled={isPending} onClick={submitReset}>
                  确认重置并部署
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </div>
  );
}
