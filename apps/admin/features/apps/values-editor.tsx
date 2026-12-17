"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
} from "@repo/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { parse } from "yaml";

import { Tag } from "@/components/design/tag";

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
  subtitle: ReactNode;
  initial: string;
  defaults: ChartDefaults;
  onCancel: () => void;
  /** 右上角的按钮。拿到当前文本和它是否合法 */
  actions: (text: string, valid: boolean) => ReactNode;
};

const PANE_HEAD =
  "flex h-12 shrink-0 items-center justify-between gap-2 border-b px-6 font-medium text-[13px]";
const PANE_BODY = "px-6 py-4 font-mono text-[13px] leading-[22px]";

/** 默认值全文，搜索时把匹配的行标出来并滚到第一处 */
function DefaultsText({ text, keyword }: { text: string; keyword: string }) {
  const first = useRef<HTMLSpanElement>(null);
  const lines = useMemo(() => text.split("\n"), [text]);
  const firstMatch = keyword
    ? lines.findIndex((line) => line.toLowerCase().includes(keyword))
    : -1;

  // biome-ignore lint/correctness/useExhaustiveDependencies: 关键词变了要重新滚到第一处匹配
  useEffect(() => {
    first.current?.scrollIntoView({ block: "center" });
  }, [keyword, firstMatch]);

  return (
    <pre
      className={`scrollbar-custom m-0 min-h-0 flex-1 overflow-auto text-neutral-600 dark:text-neutral-400 ${PANE_BODY}`}
    >
      {lines.map((line, index) => {
        const hit = keyword !== "" && line.toLowerCase().includes(keyword);
        return (
          <span
            className={
              hit
                ? "block bg-amber-100 text-foreground dark:bg-amber-900/50"
                : "block"
            }
            // biome-ignore lint/suspicious/noArrayIndexKey: 行没有别的标识，顺序也不会变
            key={index}
            ref={index === firstMatch ? first : undefined}
          >
            {line || " "}
          </span>
        );
      })}
    </pre>
  );
}

function DefaultsPane({ defaults }: { defaults: ChartDefaults }) {
  const [search, setSearch] = useState("");
  const keyword = search.trim().toLowerCase();
  const missing =
    defaults.state === "ready" &&
    keyword !== "" &&
    !defaults.text.toLowerCase().includes(keyword);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-neutral-50 dark:bg-neutral-900">
      <div className={PANE_HEAD}>
        <span>
          chart 默认值{" "}
          <span className="font-normal text-muted-foreground">只读</span>
        </span>
        <span className="flex items-center gap-2">
          {missing && (
            <span className="font-normal text-muted-foreground text-xs">
              没有匹配的行
            </span>
          )}
          <Input
            aria-label="在默认值里搜索"
            className="h-7 w-40 rounded-lg bg-background px-2.5 text-[13px] shadow-none md:text-[13px]"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索"
            type="search"
            value={search}
          />
        </span>
      </div>
      {defaults.state === "loading" && (
        <div className="px-6 py-4 text-[13px] text-muted-foreground">
          正在从集群读取 chart 的默认值…
        </div>
      )}
      {defaults.state === "error" && (
        <div className="px-6 py-4 text-[13px] text-muted-foreground">
          读不到 chart 的默认值：{defaults.message}
        </div>
      )}
      {defaults.state === "ready" && (
        <DefaultsText keyword={keyword} text={defaults.text} />
      )}
    </div>
  );
}

function YamlStatus({ problem }: { problem: string | null }) {
  if (problem === null) {
    return <Tag tone="ok">YAML 格式正确</Tag>;
  }
  return (
    <Tag className="max-w-md shrink overflow-hidden" tone="bad">
      <span className="truncate">YAML 有问题：{problem}</span>
    </Tag>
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
  const editor = useRef<HTMLTextAreaElement>(null);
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
    <Dialog onOpenChange={(next) => !next && onCancel()} open={open}>
      <DialogContent
        className="flex h-dvh w-screen max-w-none flex-col gap-0 rounded-none border-0 p-0 sm:max-w-none"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          editor.current?.focus();
        }}
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">编辑 Helm values</DialogTitle>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3.5">
          <div className="min-w-0">
            <div className="font-semibold text-base">Helm values</div>
            <DialogDescription className="mt-0.5 text-[13px]">
              {subtitle} · 左边只写要覆盖的项，右边是 chart
              的默认值，可以对照着抄
            </DialogDescription>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <YamlStatus problem={problem} />
            <Button onClick={onCancel} variant="outline">
              取消
            </Button>
            {actions(text, problem === null)}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <label className="flex min-h-0 min-w-0 flex-1 flex-col border-b md:border-r md:border-b-0">
            <span className={PANE_HEAD}>你的覆盖值</span>
            <textarea
              className={`scrollbar-custom min-h-0 flex-1 resize-none bg-background outline-none ${PANE_BODY}`}
              onChange={(event) => setText(event.target.value)}
              ref={editor}
              spellCheck={false}
              value={text}
            />
          </label>
          <DefaultsPane defaults={defaults} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
