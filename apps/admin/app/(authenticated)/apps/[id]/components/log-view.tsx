import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@repo/ui";
import type { ReactNode } from "react";

import { FIELD } from "@/components/design/styles";
import type { LogLine } from "./log-lines";

/** 实例名的颜色按它属于第几个服务轮着用；日志区在两种主题下都是深色底 */
export const INSTANCE_COLORS = [
  "text-blue-300",
  "text-violet-300",
  "text-emerald-300",
  "text-pink-300",
  "text-cyan-300",
];
const LEVEL_COLORS = { warn: "text-amber-300", error: "text-red-300" };
export const CONTROL = cn(FIELD, "h-[34px]");
export const ACTION = "h-[34px] rounded-lg px-2.5 text-[13px] shadow-none";
export const LOG_AREA =
  "scrollbar-custom mt-3 h-[28rem] overflow-auto whitespace-pre rounded-[10px] bg-neutral-950 px-4 py-3.5 font-mono text-[12.5px] text-neutral-200 leading-5 dark:border";

export function LogRow({ line, color }: { line: LogLine; color: string }) {
  return (
    <div>
      {line.time && <span>{line.time} </span>}
      {line.instance && <span className={color}>{line.instance}</span>}
      {line.instance && "  "}
      <span className={line.level ? LEVEL_COLORS[line.level] : undefined}>
        {line.text}
      </span>
    </div>
  );
}

/** realtime：经 agent 读运行中的实例；history：查 Loki 里保存的 */
export type LogsMode = "realtime" | "history";

const MODES: { value: LogsMode; label: string }[] = [
  { value: "realtime", label: "实时" },
  { value: "history", label: "历史" },
];

export function ModeSwitch({
  mode,
  onChange,
}: {
  mode: LogsMode;
  onChange: (mode: LogsMode) => void;
}) {
  return (
    <fieldset className="flex overflow-hidden rounded-lg border">
      <legend className="sr-only">日志来源</legend>
      {MODES.map((item) => (
        <Button
          aria-pressed={mode === item.value}
          className={cn(
            "h-8 rounded-none px-3 text-[13px] shadow-none",
            mode === item.value
              ? "bg-neutral-200 font-medium hover:bg-neutral-200 dark:bg-neutral-700 dark:hover:bg-neutral-700"
              : "text-muted-foreground"
          )}
          key={item.value}
          onClick={() => onChange(item.value)}
          variant="ghost"
        >
          {item.label}
        </Button>
      ))}
    </fieldset>
  );
}

/**
 * 只显示一个图标的单选菜单，放在工具条右边（时间范围、行数这类不常改的条件）。
 * 当前选的是什么写在按钮的提示和菜单里。
 */
export function OptionMenu<T extends string>({
  icon,
  label,
  value,
  options,
  onChange,
}: {
  icon: ReactNode;
  /** 这个条件叫什么，如「时间范围」 */
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const current = options.find((item) => item.value === value)?.label ?? "";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`${label}：${current}`}
          className={cn(ACTION, "w-[34px] px-0")}
          title={`${label}：${current}`}
          variant="outline"
        >
          {icon}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-muted-foreground text-xs">
          {label}
        </DropdownMenuLabel>
        {options.map((item) => (
          <DropdownMenuCheckboxItem
            checked={item.value === value}
            key={item.value}
            onCheckedChange={() => onChange(item.value)}
          >
            {item.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
