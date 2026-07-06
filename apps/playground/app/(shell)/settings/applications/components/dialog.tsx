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
import { useEffect, useState } from "react";

import type { ApplicationConfig } from "@/lib/fixtures";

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

/** 模拟保存：解析 JSON 并做最基本的字段校验 */
function parseConfig(json: string): ApplicationConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("JSON 格式不正确，请检查后重试");
  }

  const config = parsed as Partial<ApplicationConfig>;
  if (!(config.id && config.name && config.namespace)) {
    throw new Error("id / name / namespace 均为必填字段");
  }
  if (!config.playbook) {
    throw new Error("playbook 为必填字段");
  }
  if (!Array.isArray(config.services) || config.services.length === 0) {
    throw new Error("services 至少需要一项");
  }
  return config as ApplicationConfig;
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
  const isEditing = mode === "create" || mode === "edit";

  useEffect(() => {
    if (!open) {
      return;
    }
    setJson(toDisplayJson(application, mode));
    setError(undefined);
  }, [application, mode, open]);

  function closeDialog() {
    onOpenChange(false);
  }

  function submit() {
    try {
      const config = parseConfig(json);
      toast.success(mode === "create" ? "应用配置已新增" : "应用配置已保存");
      setError(undefined);
      onSaved(config);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "保存失败");
    }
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
            </div>
          )}
        </div>

        <DialogFooter>
          <Button onClick={closeDialog} variant="outline">
            关闭
          </Button>
          {isEditing ? (
            <Button onClick={submit}>保存</Button>
          ) : (
            <Button onClick={() => onModeChange("edit")}>编辑</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
