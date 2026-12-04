"use client";

import { Button, Input } from "@repo/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { parse } from "yaml";

/** values 的 YAML 是否能用：空，或者最外层是键值对。返回错误说明，没问题返回 null */
export function checkValuesYaml(text: string): string | null {
  if (text.trim() === "") {
    return null;
  }
  try {
    const parsed: unknown = parse(text);
    if (parsed === null || parsed === undefined) {
      return null;
    }
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
      return "最外层必须是键值对";
    }
    return null;
  } catch (error) {
    return error instanceof Error
      ? (error.message.split("\n")[0] ?? "YAML 格式不对")
      : "YAML 格式不对";
  }
}

export type ChartDefaults =
  | { state: "loading" }
  | { state: "ready"; text: string }
  | { state: "error"; message: string };

type ValuesEditorProps = {
  open: boolean;
  /** 标题下面的一行说明：应用名、chart、版本 */
  subtitle: string;
  initial: string;
  defaults: ChartDefaults;
  onCancel: () => void;
  /** 右上角的按钮。拿到当前文本和它是否合法 */
  actions: (text: string, valid: boolean) => ReactNode;
};

function DefaultsPane({ defaults }: { defaults: ChartDefaults }) {
  const [search, setSearch] = useState("");
  const lines = useMemo(() => {
    if (defaults.state !== "ready") {
      return [];
    }
    const keyword = search.trim().toLowerCase();
    const all = defaults.text.split("\n");
    return keyword
      ? all.filter((line) => line.toLowerCase().includes(keyword))
      : all;
  }, [defaults, search]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-l">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2">
        <span className="font-medium text-sm">
          chart 默认值{" "}
          <span className="font-normal text-muted-foreground">只读</span>
        </span>
        <Input
          aria-label="在默认值里搜索"
          className="h-8 max-w-52"
          onChange={(event) => setSearch(event.target.value)}
          placeholder="搜索"
          value={search}
        />
      </div>
      {defaults.state === "loading" && (
        <div className="p-4 text-muted-foreground text-sm">
          正在从集群读取 chart 的默认值…
        </div>
      )}
      {defaults.state === "error" && (
        <div className="p-4 text-muted-foreground text-sm">
          读不到 chart 的默认值：{defaults.message}
        </div>
      )}
      {defaults.state === "ready" && (
        <pre className="scrollbar-custom min-h-0 flex-1 overflow-auto bg-muted/40 p-4 font-mono text-xs leading-5">
          {lines.join("\n") || "（没有匹配的行）"}
        </pre>
      )}
    </div>
  );
}

/** 全屏的 Helm values 编辑器：左边写覆盖值，右边对照 chart 的默认值 */
export function ValuesEditor({
  open,
  subtitle,
  initial,
  defaults,
  onCancel,
  actions,
}: ValuesEditorProps) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    if (open) {
      setText(initial);
    }
  }, [open, initial]);

  if (!open) {
    return null;
  }
  const problem = checkValuesYaml(text);

  return (
    <div
      aria-label="Helm values 编辑器"
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col bg-background"
      role="dialog"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="min-w-0">
          <div className="font-semibold">Helm values</div>
          <div className="truncate text-muted-foreground text-sm">
            {subtitle} · 左边只写要覆盖的项，右边是 chart 的默认值，可以对照着抄
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={
              problem ? "text-destructive text-sm" : "text-green-700 text-sm"
            }
          >
            {problem ? `YAML 有问题：${problem}` : "YAML 格式正确"}
          </span>
          <Button onClick={onCancel} variant="outline">
            取消
          </Button>
          {actions(text, problem === null)}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <label className="flex min-h-0 min-w-0 flex-1 flex-col">
          <span className="border-b px-4 py-3 font-medium text-sm">
            你的覆盖值
          </span>
          <textarea
            className="scrollbar-custom min-h-0 flex-1 resize-none bg-background p-4 font-mono text-xs leading-5 outline-none"
            onChange={(event) => setText(event.target.value)}
            spellCheck={false}
            value={text}
          />
        </label>
        <DefaultsPane defaults={defaults} />
      </div>
    </div>
  );
}
