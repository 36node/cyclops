"use client";

import { Button, Card, toast } from "@repo/ui";
import { DownloadIcon } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";

import { downloadText, formatDownloadStamp } from "./download-text";
import { InstancePagination } from "./instance-pagination";
import { InstanceTabBar } from "./instance-tab-bar";
import { LogsRefreshControl, useAutoRefresh } from "./logs-refresh-control";
import { useVisibleRows } from "./use-visible-rows";

const LINE_HEIGHT_PX = 20;

export type LogsCardProps = {
  basePath: string;
  instanceName: string;
  lines: string[];
};

export function LogsCard({ basePath, instanceName, lines }: LogsCardProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const pageSize = useVisibleRows(containerRef, {
    fallback: 30,
    lineHeight: LINE_HEIGHT_PX,
  });
  const reversedLines = useMemo(() => lines.slice().reverse(), [lines]);
  const totalPages = Math.max(1, Math.ceil(lines.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const visibleLines = reversedLines.slice(start, start + pageSize);

  const handleDownload = () => {
    const filename = `${instanceName}-logs-${formatDownloadStamp()}.log`;
    downloadText(filename, lines.join("\n"));
  };

  const runRefresh = useCallback((silent: boolean) => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
      if (!silent) {
        toast.info("设计稿：日志已刷新（模拟数据不会变化）");
      }
    }, 600);
  }, []);

  const autoRefresh = useAutoRefresh({
    onRefresh: useCallback(() => runRefresh(true), [runRefresh]),
    paused: safePage > 0,
  });

  const handleRefresh = () => {
    autoRefresh.markRefreshed();
    runRefresh(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <InstanceTabBar
        actions={
          <>
            <LogsRefreshControl
              enableLive
              intervalMs={autoRefresh.intervalMs}
              onIntervalChange={autoRefresh.setIntervalMs}
              onRefresh={handleRefresh}
              paused={safePage > 0}
              refreshAriaLabel="刷新日志"
              refreshing={refreshing}
              secondsSinceRefresh={autoRefresh.secondsSinceRefresh}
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
      <Card className="flex min-h-0 flex-1 flex-col rounded-lg shadow-sm">
        <div
          className="scrollbar-custom min-h-0 flex-1 overflow-auto px-6 py-2"
          ref={containerRef}
        >
          <pre className="whitespace-pre-wrap break-words font-mono text-foreground text-sm leading-5">
            {visibleLines.length === 0 ? "暂无日志" : visibleLines.join("\n")}
          </pre>
        </div>
      </Card>
      <InstancePagination
        currentPage={safePage}
        onPageChange={setPage}
        total={lines.length}
        totalPages={totalPages}
      />
    </div>
  );
}
