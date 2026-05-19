"use client";

import { Button, Card } from "@repo/ui";
import { DownloadIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { LogEntry, LogQueryMode } from "@/features/application";
import { pollInstanceLogsAction } from "@/features/application/instance-actions";
import { downloadText, formatDownloadStamp } from "./download-text";
import { InstancePagination } from "./instance-pagination";
import { InstanceTabBar } from "./instance-tab-bar";
import { useVisibleRows } from "./use-visible-rows";

const POLL_INTERVAL_MS = 5000;
const LINE_HEIGHT_PX = 20;
const MAX_BUFFERED_ENTRIES = 5000;
const NS_PER_MS = 1_000_000n;

// 日志时间统一按集群业务时区显示，避免运维同事跨时区出差时显示漂移。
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

export type LogsViewProps = {
  appId: string;
  basePath: string;
  serviceName: string;
  instanceName: string;
  initialEntries: LogEntry[];
  initialLastNs: string | null;
  initialMode: LogQueryMode;
};

export function LogsView({
  appId,
  basePath,
  serviceName,
  instanceName,
  initialEntries,
  initialLastNs,
  initialMode: _initialMode,
}: LogsViewProps) {
  const [entries, setEntries] = useState<LogEntry[]>(initialEntries);
  const [lastNs, setLastNs] = useState<string | null>(initialLastNs);
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inflightRef = useRef(false);
  const lastNsRef = useRef<string | null>(initialLastNs);
  const containerRef = useRef<HTMLDivElement>(null);
  const pageSize = useVisibleRows(containerRef, {
    fallback: 30,
    lineHeight: LINE_HEIGHT_PX,
  });

  useEffect(() => {
    lastNsRef.current = lastNs;
  }, [lastNs]);

  // entries 内存里保持升序（旧→新），方便 append 与导出；展示时反向切片，使最新在顶部
  const reversedEntries = useMemo(() => entries.slice().reverse(), [entries]);
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const visibleEntries = reversedEntries.slice(start, start + pageSize);

  const fetchOnce = useCallback(async () => {
    if (inflightRef.current) {
      return;
    }
    const cursor = lastNsRef.current ?? fallbackSinceNs();
    inflightRef.current = true;
    try {
      const result = await pollInstanceLogsAction({
        appId,
        instanceName,
        serviceName,
        sinceNs: cursor,
      });
      setError(null);
      if (result.entries.length > 0) {
        setEntries((previous) => {
          const merged = [...previous, ...result.entries];
          if (merged.length > MAX_BUFFERED_ENTRIES) {
            return merged.slice(merged.length - MAX_BUFFERED_ENTRIES);
          }
          return merged;
        });
      }
      setLastNs(result.lastNs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "拉取日志失败");
    } finally {
      inflightRef.current = false;
    }
  }, [appId, instanceName, serviceName]);

  useEffect(() => {
    const handle = setInterval(() => {
      fetchOnce();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(handle);
  }, [fetchOnce]);

  const handleDownload = () => {
    const filename = `${instanceName}-${formatDownloadStamp()}.log`;
    downloadText(filename, serializeEntries(entries));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <InstanceTabBar
        actions={
          <Button
            aria-label="下载已加载日志"
            onClick={handleDownload}
            size="icon"
            type="button"
            variant="ghost"
          >
            <DownloadIcon className="size-4" />
          </Button>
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
          className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden px-6 py-2"
          ref={containerRef}
        >
          <pre className="whitespace-pre font-mono text-foreground text-sm leading-5">
            {visibleEntries.length === 0
              ? "暂无日志"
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
