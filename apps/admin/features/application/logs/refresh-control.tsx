"use client";

import {
  Button,
  ButtonGroup,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@repo/ui";
import { ChevronDownIcon, RefreshCwIcon } from "lucide-react";

export const LIVE_REFRESH_VALUE = "live";

const OFF_REFRESH_VALUE = "off";

const AUTO_REFRESH_OPTIONS = [
  { label: "5s", value: 5000 },
  { label: "10s", value: 10_000 },
  { label: "30s", value: 30_000 },
  { label: "1m", value: 60_000 },
] as const;

export type LogsRefreshMode =
  | (typeof AUTO_REFRESH_OPTIONS)[number]["value"]
  | typeof LIVE_REFRESH_VALUE
  | null;

export type LogsRefreshControlProps = {
  mode: LogsRefreshMode;
  onModeChange: (value: LogsRefreshMode) => void;
  onRefresh: () => void;
  paused: boolean;
  refreshAriaLabel: string;
  refreshing: boolean;
  secondsSinceRefresh: number | null;
};

export function LogsRefreshControl({
  mode,
  onModeChange,
  onRefresh,
  paused,
  refreshAriaLabel,
  refreshing,
  secondsSinceRefresh,
}: LogsRefreshControlProps) {
  const selected =
    mode === LIVE_REFRESH_VALUE
      ? { label: "Live", value: LIVE_REFRESH_VALUE }
      : AUTO_REFRESH_OPTIONS.find((option) => option.value === mode);

  let statusText: string | null = null;
  if (mode === LIVE_REFRESH_VALUE) {
    statusText = paused ? "回到第 1 页恢复实时日志" : "实时日志已开启";
  } else if (mode !== null) {
    if (paused) {
      statusText = "回到第 1 页恢复自动刷新";
    } else if (secondsSinceRefresh !== null) {
      statusText = `上次刷新 ${secondsSinceRefresh} 秒前`;
    }
  }

  return (
    <div className="flex items-center gap-2">
      {statusText ? (
        <span className="text-muted-foreground text-xs">{statusText}</span>
      ) : null}
      <ButtonGroup>
        <Button
          aria-label={refreshAriaLabel}
          disabled={refreshing}
          onClick={onRefresh}
          size="icon"
          type="button"
          variant="ghost"
        >
          <RefreshCwIcon
            className={refreshing ? "size-4 animate-spin" : "size-4"}
          />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label="自动刷新间隔"
              className="gap-1 px-2"
              type="button"
              variant="ghost"
            >
              {selected ? (
                <span className="text-xs">{selected.label}</span>
              ) : null}
              <ChevronDownIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              onValueChange={(value) => {
                if (value === OFF_REFRESH_VALUE) {
                  onModeChange(null);
                  return;
                }
                if (value === LIVE_REFRESH_VALUE) {
                  onModeChange(LIVE_REFRESH_VALUE);
                  return;
                }
                onModeChange(Number(value) as LogsRefreshMode);
              }}
              value={mode === null ? OFF_REFRESH_VALUE : String(mode)}
            >
              <DropdownMenuRadioItem value={OFF_REFRESH_VALUE}>
                关闭
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value={LIVE_REFRESH_VALUE}>
                Live
              </DropdownMenuRadioItem>
              {AUTO_REFRESH_OPTIONS.map((option) => (
                <DropdownMenuRadioItem
                  key={option.value}
                  value={String(option.value)}
                >
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
    </div>
  );
}
