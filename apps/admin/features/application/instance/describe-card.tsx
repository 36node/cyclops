"use client";

import { Button, Card } from "@repo/ui";
import { DownloadIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { downloadText, formatDownloadStamp } from "./download-text";
import { InstancePagination } from "./instance-pagination";
import { InstanceTabBar } from "./instance-tab-bar";
import { useVisibleRows } from "./use-visible-rows";

const LINE_HEIGHT_PX = 20;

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
  const lines = useMemo(() => text.split("\n"), [text]);
  const containerRef = useRef<HTMLDivElement>(null);
  const pageSize = useVisibleRows(containerRef, {
    fallback: 30,
    lineHeight: LINE_HEIGHT_PX,
  });

  const totalPages = Math.max(1, Math.ceil(lines.length / pageSize));
  const [page, setPage] = useState(0);
  const safePage = Math.min(page, totalPages - 1);

  const start = safePage * pageSize;
  const visibleLines = lines.slice(start, start + pageSize);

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
        <div
          className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden px-6 py-2"
          ref={containerRef}
        >
          <pre className="whitespace-pre font-mono text-foreground text-sm leading-5">
            {visibleLines.join("\n")}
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
