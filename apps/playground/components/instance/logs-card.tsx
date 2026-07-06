"use client";

import { Button, Card, toast } from "@repo/ui";
import { DownloadIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";

import { downloadText, formatDownloadStamp } from "./download-text";
import { InstanceTabBar } from "./instance-tab-bar";

export type LogsCardProps = {
  basePath: string;
  instanceName: string;
  lines: string[];
};

export function LogsCard({ basePath, instanceName, lines }: LogsCardProps) {
  const [refreshing, setRefreshing] = useState(false);

  const handleDownload = () => {
    const filename = `${instanceName}-logs-${formatDownloadStamp()}.log`;
    downloadText(filename, lines.join("\n"));
  };

  const handleRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
      toast.info("设计稿：日志已刷新（模拟数据不会变化）");
    }, 600);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <InstanceTabBar
        actions={
          <>
            <Button
              aria-label="刷新日志"
              disabled={refreshing}
              onClick={handleRefresh}
              size="icon"
              type="button"
              variant="ghost"
            >
              <RefreshCwIcon
                className={refreshing ? "size-4 animate-spin" : "size-4"}
              />
            </Button>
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
        <div className="scrollbar-custom min-h-0 flex-1 overflow-auto px-6 py-2">
          <pre className="whitespace-pre font-mono text-foreground text-sm leading-5">
            {lines.join("\n")}
          </pre>
        </div>
      </Card>
    </div>
  );
}
