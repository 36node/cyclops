import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui";
import { SettingsIcon } from "lucide-react";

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
/** 日志区所在的容器：窄的时候工具条和日志行跟着它的宽度换排法 */
export const LOGS_ROOT = "@container";
/** 高度跟着内容走，超过上限在里面滚动；长行折行，不横向滚动 */
export const LOG_AREA =
  "scrollbar-custom mt-3 max-h-[560px] min-h-[320px] overflow-y-auto rounded-[10px] bg-neutral-950 px-4 py-3 font-mono text-[12.5px] text-neutral-200 leading-5 dark:border";
/** 工具条里的搜索框：不占满一行，窄的时候和筛选框平分 */
export const SEARCH_BOX =
  "min-w-[140px] shrink grow-0 basis-[260px] @max-[640px]:grow @max-[640px]:basis-[140px]";
export const FOOTER =
  "mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-muted-foreground text-xs";

/**
 * 显示用的名字：去掉前面的「应用名-」（服务和实例都以它开头，每行都带着太长）。
 * 查询仍然用完整的名字。
 */
export function shortName(name: string, release: string): string {
  const prefix = `${release}-`;
  return name.startsWith(prefix) && name.length > prefix.length
    ? name.slice(prefix.length)
    : name;
}

/** 时间和实例在左，内容在右、长了折行；容器窄的时候上下排 */
export function LogRow({ line, color }: { line: LogLine; color: string }) {
  return (
    <div className="flex @max-[640px]:flex-col items-baseline gap-x-3.5 @max-[640px]:py-1">
      {(line.time || line.instance) && (
        <span className="flex-none whitespace-nowrap @max-[640px]:text-[11.5px]">
          {line.time && <span className="text-neutral-400">{line.time}</span>}
          {line.time && line.instance && " "}
          {line.instance && <span className={color}>{line.instance}</span>}
        </span>
      )}
      <span
        className={cn(
          "min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]",
          line.level && LEVEL_COLORS[line.level]
        )}
      >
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
const MENU_LABEL = "text-muted-foreground text-xs";

type LogsMenuProps = {
  mode: LogsMode;
  onModeChange: (mode: LogsMode) => void;
  /** 看多少：实时是行数，历史是时间范围。没有日志可看的状态下不给 */
  amount?: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  };
  /** 只有实时日志能暂停 */
  pause?: { paused: boolean; onToggle: () => void };
  /** 没有可下载的内容时不给 */
  onDownload?: () => void;
};

/** 工具条最右边的齿轮：日志来源、看多少、暂停和下载都收在这一个菜单里 */
export function LogsMenu({
  mode,
  onModeChange,
  amount,
  pause,
  onDownload,
}: LogsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label="日志设置"
          className={cn(ACTION, "ml-auto w-[34px] flex-none px-0")}
          title="日志设置"
          variant="outline"
        >
          <SettingsIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[200px]">
        <DropdownMenuLabel className={MENU_LABEL}>日志来源</DropdownMenuLabel>
        {MODES.map((item) => (
          <DropdownMenuCheckboxItem
            checked={item.value === mode}
            key={item.value}
            onCheckedChange={() => onModeChange(item.value)}
          >
            {item.label}
          </DropdownMenuCheckboxItem>
        ))}
        {amount && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className={MENU_LABEL}>
              {amount.label}
            </DropdownMenuLabel>
            {amount.options.map((item) => (
              <DropdownMenuCheckboxItem
                checked={item.value === amount.value}
                key={item.value}
                onCheckedChange={() => amount.onChange(item.value)}
              >
                {item.label}
              </DropdownMenuCheckboxItem>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        {pause && (
          <DropdownMenuItem className="pl-8" onSelect={pause.onToggle}>
            {pause.paused ? "继续刷新" : "暂停刷新"}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className="pl-8"
          disabled={!onDownload}
          onSelect={onDownload}
        >
          下载
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
