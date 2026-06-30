"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Textarea,
  toast,
} from "@repo/ui";
import { useEffect, useState, useTransition } from "react";

import type { ApplicationConfig } from "@/features/application";
import {
  createApplicationConfigAction,
  updateApplicationConfigAction,
} from "../action";

export type DialogMode = "create" | "edit" | "view";

type ApplicationConfigDialogProps = {
  application: ApplicationConfig | null;
  mode: DialogMode;
  onModeChange: (mode: DialogMode) => void;
  onOpenChange: (open: boolean) => void;
  onSaved: (application: ApplicationConfig) => void;
  open: boolean;
};

function toDisplayJson(
  application: ApplicationConfig | null,
  mode: DialogMode
) {
  if (application) {
    return JSON.stringify(application, null, 2);
  }

  if (mode === "create") {
    return JSON.stringify(
      {
        id: "",
        name: "",
        namespace: "",
        playbook: {
          image: "",
          inventory: "",
          site: "",
          tag: "",
        },
        services: [
          {
            name: "",
            type: "Deployment",
          },
        ],
      },
      null,
      2
    );
  }

  return "";
}

function modeTitle(application: ApplicationConfig | null, mode: DialogMode) {
  if (mode === "create") {
    return "新增应用配置";
  }
  return application?.name ?? "应用配置";
}

function modeDescription(
  application: ApplicationConfig | null,
  mode: DialogMode
) {
  if (mode === "create") {
    return "填写完整应用 JSON 配置后保存";
  }
  if (!application) {
    return;
  }
  return application.namespace;
}

export function ApplicationConfigDialog({
  application,
  mode,
  onModeChange,
  onOpenChange,
  onSaved,
  open,
}: ApplicationConfigDialogProps) {
  const [json, setJson] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [details, setDetails] = useState<Record<string, string> | undefined>();
  const [isPending, startTransition] = useTransition();
  const isEditing = mode === "create" || mode === "edit";

  useEffect(() => {
    if (!open) {
      return;
    }
    setJson(toDisplayJson(application, mode));
    setError(undefined);
    setDetails(undefined);
  }, [application, mode, open]);

  function closeDialog() {
    onOpenChange(false);
  }

  function submit() {
    startTransition(async () => {
      const result =
        mode === "create"
          ? await createApplicationConfigAction({ json })
          : await updateApplicationConfigAction({
              id: application?.id ?? "",
              json,
            });

      if (result.success) {
        toast.success(mode === "create" ? "应用配置已新增" : "应用配置已保存");
        setError(undefined);
        setDetails(undefined);
        onSaved(result.data);
        return;
      }

      setError(result.error.message);
      setDetails(result.error.details);
    });
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{modeTitle(application, mode)}</DialogTitle>
          <DialogDescription>
            {modeDescription(application, mode)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
          {isEditing ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
              {mode === "edit" && (
                <p className="text-muted-foreground text-sm">
                  应用 id 是外部引用键，编辑时不允许修改。
                </p>
              )}
              <div className="min-h-0 flex-1 p-1">
                <Textarea
                  className="!field-sizing-fixed h-full min-h-40 resize-none overflow-auto whitespace-pre font-mono text-sm leading-5"
                  disabled={isPending}
                  onChange={(event) => setJson(event.target.value)}
                  value={json}
                />
              </div>
            </div>
          ) : (
            <pre className="max-h-[min(680px,calc(100svh-15rem))] overflow-auto rounded-md border bg-secondary p-4 font-mono text-sm leading-5">
              <code>{json}</code>
            </pre>
          )}

          {error && (
            <div className="max-h-56 shrink-0 overflow-y-auto rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive text-sm">
              <div className="font-medium">{error}</div>
              {details && (
                <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                  {Object.entries(details).map(([field, message]) => (
                    <li className="min-w-0 break-words" key={field}>
                      <span className="font-mono">{field}</span>
                      {`：${message}`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button disabled={isPending} onClick={closeDialog} variant="outline">
            关闭
          </Button>
          {isEditing ? (
            <Button disabled={isPending} onClick={submit}>
              {isPending ? "保存中..." : "保存"}
            </Button>
          ) : (
            <Button onClick={() => onModeChange("edit")}>编辑</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
