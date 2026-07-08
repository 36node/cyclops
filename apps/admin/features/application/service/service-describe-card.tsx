"use client";

import { Button, Card } from "@repo/ui";
import { DownloadIcon } from "lucide-react";

import { DetailTabBar } from "@/features/application/detail-tabs";
import { downloadText, formatDownloadStamp } from "../instance/download-text";

export type ServiceDescribeCardProps = {
  basePath: string;
  serviceName: string;
  text: string;
};

export function ServiceDescribeCard({
  basePath,
  serviceName,
  text,
}: ServiceDescribeCardProps) {
  const handleDownload = () => {
    const filename = `${serviceName}-describe-${formatDownloadStamp()}.txt`;
    downloadText(filename, text);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <DetailTabBar
        actions={
          <Button
            aria-label="下载部署信息"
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
      <Card className="flex min-h-0 flex-1 flex-col rounded-lg shadow-sm">
        <div className="min-h-0 flex-1 overflow-auto px-6 py-2">
          <pre className="whitespace-pre-wrap break-words font-mono text-foreground text-sm leading-5 [overflow-wrap:anywhere]">
            {text || "暂无部署信息"}
          </pre>
        </div>
      </Card>
    </div>
  );
}
