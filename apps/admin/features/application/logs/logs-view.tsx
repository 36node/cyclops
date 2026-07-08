"use client";

import { Button, Card } from "@repo/ui";
import { DownloadIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { LogEntry, LogQueryMode } from "@/features/application";
import { DetailTabBar } from "@/features/application/detail-tabs";
import { downloadText, formatDownloadStamp } from "../instance/download-text";
import { InstancePagination } from "../instance/instance-pagination";
import { useVisibleRows } from "../instance/use-visible-rows";
import {
  pollInstanceLogsAction,
  pollServiceLogsAction,
} from "../instance-actions";
import {
  LIVE_REFRESH_VALUE,
  LogsRefreshControl,
  type LogsRefreshMode,
} from "./refresh-control";

const LINE_HEIGHT_PX = 20;
const MAX_BUFFERED_ENTRIES = 5000;
const NS_PER_MS = 1_000_000n;
const TICK_MS = 1000;
const LIVE_RECONNECT_MAX_MS = 64_000;

const DISPLAY_TIMEZONE = "Asia/Shanghai";

const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  fractionalSecondDigits: 3,
  hour: "2-digit",
  hour12: false,
  minute: "2-digit",
  month: "2-digit",
  second: "2-digit",
  timeZone: DISPLAY_TIMEZONE,
  year: "numeric",
});

type LogScope =
  | {
      type: "service";
      serviceName: string;
    }
  | {
      type: "instance";
      serviceName: string;
      instanceName: string;
    };

type PollResult = {
  entries: LogEntry[];
  mode: LogQueryMode;
  lastNs: string;
};

export type ApplicationLogsViewProps = {
  appId: string;
  basePath: string;
  downloadName: string;
  downloadUrl?: string;
  emptyText: string;
  initialEntries: LogEntry[];
  initialLastNs: string | null;
  initialMode: LogQueryMode;
  refreshAriaLabel: string;
  scope: LogScope;
};

function fallbackSinceNs(): string {
  return (BigInt(Date.now() - 1000) * NS_PER_MS).toString();
}

function formatEntryDate(entry: LogEntry): string {
  const tsNs = entry.tsNs;
  if (!tsNs) {
    return "";
  }
  const ms = Number(BigInt(tsNs) / NS_PER_MS);
  if (!Number.isFinite(ms)) {
    return "";
  }
  const parts = DATE_FORMATTER.formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}.${get("fractionalSecond")}`;
}

function serializeEntries(entries: LogEntry[]): string {
  return entries
    .map((entry) => `${formatEntryDate(entry)} ${entry.line}`)
    .join("\n");
}

function entryKey(entry: LogEntry): string {
  return `${entry.tsNs}\u0000${JSON.stringify(entry.stream ?? {})}\u0000${entry.line}`;
}

function mergeEntries(previous: LogEntry[], next: LogEntry[]): LogEntry[] {
  if (next.length === 0) {
    return previous;
  }
  const seen = new Set(previous.map(entryKey));
  const merged = [...previous];
  for (const entry of next) {
    const key = entryKey(entry);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(entry);
    }
  }
  merged.sort((left, right) => {
    if (left.tsNs.length !== right.tsNs.length) {
      return left.tsNs.length - right.tsNs.length;
    }
    return left.tsNs.localeCompare(right.tsNs);
  });
  if (merged.length > MAX_BUFFERED_ENTRIES) {
    return merged.slice(merged.length - MAX_BUFFERED_ENTRIES);
  }
  return merged;
}

function liveUrl(input: {
  appId: string;
  instanceName: string | null;
  scopeType: LogScope["type"];
  serviceName: string;
  sinceNs: string;
}): string {
  const { appId, instanceName, scopeType, serviceName, sinceNs } = input;
  const params = new URLSearchParams({ sinceNs });
  if (scopeType === "service") {
    return `/api/applications/${encodeURIComponent(appId)}/services/${encodeURIComponent(
      serviceName
    )}/logs/live?${params.toString()}`;
  }
  return `/api/applications/${encodeURIComponent(appId)}/services/${encodeURIComponent(
    serviceName
  )}/instances/${encodeURIComponent(instanceName ?? "")}/logs/live?${params.toString()}`;
}

export function ApplicationLogsView({
  appId,
  basePath,
  downloadName,
  downloadUrl,
  emptyText,
  initialEntries,
  initialLastNs,
  refreshAriaLabel,
  scope,
}: ApplicationLogsViewProps) {
  const [entries, setEntries] = useState<LogEntry[]>(initialEntries);
  const [lastNs, setLastNs] = useState<string | null>(initialLastNs);
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [refreshMode, setRefreshMode] = useState<LogsRefreshMode>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<number | null>(null);
  const [visible, setVisible] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [, setTick] = useState(0);
  const inflightRef = useRef(false);
  const lastNsRef = useRef<string | null>(initialLastNs);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectDelayRef = useRef(1000);
  const containerRef = useRef<HTMLDivElement>(null);
  const pageSize = useVisibleRows(containerRef, {
    fallback: 30,
    lineHeight: LINE_HEIGHT_PX,
  });
  const scopeType = scope.type;
  const serviceName = scope.serviceName;
  const instanceName = scope.type === "instance" ? scope.instanceName : null;

  useEffect(() => {
    lastNsRef.current = lastNs;
  }, [lastNs]);

  useEffect(() => {
    const handleVisibility = () => {
      setVisible(document.visibilityState === "visible");
    };
    handleVisibility();
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  const reversedEntries = useMemo(() => entries.slice().reverse(), [entries]);
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const visibleEntries = reversedEntries.slice(start, start + pageSize);
  const paused = safePage > 0 || !visible;

  const poll = useCallback((): Promise<PollResult> => {
    const sinceNs = lastNsRef.current ?? fallbackSinceNs();
    if (scopeType === "service") {
      return pollServiceLogsAction({
        appId,
        serviceName,
        sinceNs,
      });
    }
    return pollInstanceLogsAction({
      appId,
      instanceName: instanceName ?? "",
      serviceName,
      sinceNs,
    });
  }, [appId, instanceName, scopeType, serviceName]);

  const fetchOnce = useCallback(
    async (silent = false) => {
      if (inflightRef.current) {
        return;
      }
      inflightRef.current = true;
      setRefreshing(true);
      try {
        const result = await poll();
        setError(null);
        setEntries((previous) => mergeEntries(previous, result.entries));
        setLastNs(result.lastNs);
        setLastRefreshedAt(Date.now());
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "拉取日志失败");
        }
      } finally {
        inflightRef.current = false;
        setRefreshing(false);
      }
    },
    [poll]
  );

  useEffect(() => {
    if (!(typeof refreshMode === "number" && !paused)) {
      return;
    }
    let cancelled = false;
    let timer: number | null = null;

    const run = async () => {
      await fetchOnce(true);
      if (cancelled) {
        return;
      }
      timer = window.setTimeout(run, refreshMode);
    };

    run();

    return () => {
      cancelled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [fetchOnce, paused, refreshMode]);

  useEffect(() => {
    if (typeof refreshMode !== "number") {
      return;
    }
    const id = window.setInterval(() => {
      setTick((tick) => tick + 1);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [refreshMode]);

  useEffect(() => {
    if (refreshMode !== LIVE_REFRESH_VALUE || paused) {
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const connect = async () => {
      await fetchOnce(true);
      if (cancelled) {
        return;
      }
      const sinceNs = lastNsRef.current ?? fallbackSinceNs();
      const source = new EventSource(
        liveUrl({ appId, instanceName, scopeType, serviceName, sinceNs })
      );
      eventSourceRef.current = source;

      const scheduleReconnect = () => {
        source.close();
        if (eventSourceRef.current === source) {
          eventSourceRef.current = null;
        }
        if (cancelled || reconnectTimerRef.current !== null) {
          return;
        }
        const delayMs = reconnectDelayRef.current;
        setError(`实时日志连接已断开，${delayMs / 1000} 秒后重试`);
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          reconnectDelayRef.current = Math.min(
            reconnectDelayRef.current * 2,
            LIVE_RECONNECT_MAX_MS
          );
          connect();
        }, delayMs);
      };

      source.addEventListener("log", (event) => {
        try {
          const entry = JSON.parse((event as MessageEvent).data) as LogEntry;
          setEntries((previous) => mergeEntries(previous, [entry]));
          setLastNs(entry.tsNs);
          setLastRefreshedAt(Date.now());
          setError(null);
          reconnectDelayRef.current = 1000;
        } catch {
          setError("解析实时日志失败");
        }
      });

      source.addEventListener("end", () => {
        scheduleReconnect();
      });

      source.onerror = () => {
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      cancelled = true;
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };
  }, [
    appId,
    fetchOnce,
    instanceName,
    paused,
    refreshMode,
    scopeType,
    serviceName,
  ]);

  const secondsSinceRefresh =
    lastRefreshedAt === null
      ? null
      : Math.max(0, Math.floor((Date.now() - lastRefreshedAt) / 1000));

  const handleRefresh = () => {
    fetchOnce(false);
  };

  const handleDownload = () => {
    if (downloadUrl) {
      window.location.assign(downloadUrl);
      return;
    }
    const filename = `${downloadName}-logs-${formatDownloadStamp()}.log`;
    downloadText(filename, serializeEntries(entries));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <DetailTabBar
        actions={
          <>
            <LogsRefreshControl
              mode={refreshMode}
              onModeChange={setRefreshMode}
              onRefresh={handleRefresh}
              paused={paused}
              refreshAriaLabel={refreshAriaLabel}
              refreshing={refreshing}
              secondsSinceRefresh={secondsSinceRefresh}
            />
            <Button
              aria-label="下载日志"
              onClick={handleDownload}
              size="icon"
              type="button"
              variant="ghost"
            >
              <DownloadIcon className="size-4" />
            </Button>
          </>
        }
        basePath={basePath}
      />
      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-2 text-destructive text-xs">
          {error}
        </div>
      )}
      <Card className="flex min-h-0 flex-1 flex-col rounded-lg shadow-sm">
        <div
          className="scrollbar-custom min-h-0 flex-1 overflow-auto px-6 py-2"
          ref={containerRef}
        >
          <pre className="whitespace-pre-wrap break-words font-mono text-foreground text-sm leading-5 [overflow-wrap:anywhere]">
            {visibleEntries.length === 0
              ? emptyText
              : visibleEntries
                  .map((entry) => `${formatEntryDate(entry)} ${entry.line}`)
                  .join("\n")}
          </pre>
        </div>
      </Card>
      <InstancePagination
        currentPage={safePage}
        onPageChange={setPage}
        total={entries.length}
        totalPages={totalPages}
      />
    </div>
  );
}
