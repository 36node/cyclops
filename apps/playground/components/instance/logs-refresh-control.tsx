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
import { useCallback, useEffect, useRef, useState } from "react";

const TICK_MS = 1000;
const MS_PER_SECOND = 1000;

const AUTO_REFRESH_OPTIONS = [
  { label: "5s", value: 5000 },
  { label: "10s", value: 10_000 },
  { label: "30s", value: 30_000 },
  { label: "1m", value: 60_000 },
] as const;

const LIVE_VALUE = "live";
const OFF_VALUE = "off";

export type AutoRefreshMode = number | typeof LIVE_VALUE | null;

export type UseAutoRefreshOptions = {
  /** Fired on each auto-refresh tick (should be a silent refresh). */
  onRefresh: () => void;
  /** When true (e.g. user is browsing history pages), auto-refresh is suspended. */
  paused: boolean;
};

export type AutoRefreshState = {
  intervalMs: AutoRefreshMode;
  setIntervalMs: (value: AutoRefreshMode) => void;
  /** Call when a manual refresh happens so the "上次刷新" label stays accurate. */
  markRefreshed: () => void;
  secondsSinceRefresh: number | null;
};

export function useAutoRefresh({
  onRefresh,
  paused,
}: UseAutoRefreshOptions): AutoRefreshState {
  const [intervalMs, setIntervalMs] = useState<AutoRefreshMode>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<number | null>(null);
  const [visible, setVisible] = useState(true);
  const [, setTick] = useState(0);
  const onRefreshRef = useRef(onRefresh);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    const handleVisibility = () => {
      setVisible(document.visibilityState === "visible");
    };
    handleVisibility();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const active = typeof intervalMs === "number" && !paused && visible;

  useEffect(() => {
    if (!(active && typeof intervalMs === "number")) {
      return;
    }
    const fire = () => {
      setLastRefreshedAt(Date.now());
      onRefreshRef.current();
    };
    // Refresh immediately when auto-refresh (re)activates: on enabling an
    // interval, on returning to page 0, or when the tab becomes visible again.
    fire();
    const id = window.setInterval(fire, intervalMs);
    return () => {
      window.clearInterval(id);
    };
  }, [active, intervalMs]);

  useEffect(() => {
    if (typeof intervalMs !== "number") {
      return;
    }
    const id = window.setInterval(() => {
      setTick((tick) => tick + 1);
    }, TICK_MS);
    return () => {
      window.clearInterval(id);
    };
  }, [intervalMs]);

  const markRefreshed = useCallback(() => {
    setLastRefreshedAt(Date.now());
  }, []);

  const secondsSinceRefresh =
    lastRefreshedAt === null
      ? null
      : Math.max(0, Math.floor((Date.now() - lastRefreshedAt) / MS_PER_SECOND));

  return { intervalMs, markRefreshed, secondsSinceRefresh, setIntervalMs };
}

export type LogsRefreshControlProps = {
  refreshing: boolean;
  onRefresh: () => void;
  intervalMs: AutoRefreshMode;
  onIntervalChange: (value: AutoRefreshMode) => void;
  paused: boolean;
  secondsSinceRefresh: number | null;
  refreshAriaLabel: string;
  enableLive?: boolean;
};

export function LogsRefreshControl({
  enableLive = false,
  intervalMs,
  onIntervalChange,
  onRefresh,
  paused,
  refreshAriaLabel,
  refreshing,
  secondsSinceRefresh,
}: LogsRefreshControlProps) {
  const selected =
    intervalMs === LIVE_VALUE
      ? { label: "Live", value: LIVE_VALUE }
      : AUTO_REFRESH_OPTIONS.find((option) => option.value === intervalMs);

  let statusText: string | null = null;
  if (intervalMs === LIVE_VALUE) {
    statusText = paused ? "回到第 1 页恢复实时日志" : "实时日志已开启";
  } else if (intervalMs !== null) {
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
                if (value === OFF_VALUE) {
                  onIntervalChange(null);
                  return;
                }
                if (value === LIVE_VALUE) {
                  onIntervalChange(LIVE_VALUE);
                  return;
                }
                onIntervalChange(Number(value));
              }}
              value={intervalMs === null ? OFF_VALUE : String(intervalMs)}
            >
              <DropdownMenuRadioItem value={OFF_VALUE}>
                关闭
              </DropdownMenuRadioItem>
              {enableLive ? (
                <DropdownMenuRadioItem value={LIVE_VALUE}>
                  Live
                </DropdownMenuRadioItem>
              ) : null}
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
