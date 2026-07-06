"use client";

import { Button, Card } from "@repo/ui";
import { DownloadIcon } from "lucide-react";

import { downloadText, formatDownloadStamp } from "./download-text";
import { InstanceTabBar } from "./instance-tab-bar";

export type DescribeCardProps = {
  basePath: string;
  instanceName: string;
  text: string;
};

export function DescribeCard({
  basePath,
  instanceName,
  text,
}: DescribeCardProps) {
  const handleDownload = () => {
    const filename = `${instanceName}-describe-${formatDownloadStamp()}.txt`;
    downloadText(filename, text);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <InstanceTabBar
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
          <pre className="whitespace-pre font-mono text-foreground text-sm leading-5">
            {text}
          </pre>
        </div>
      </Card>
    </div>
  );
}
