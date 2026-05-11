import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui";

import { formatBytes, formatPercent } from "./format";

export function DiskUsageBar({
  totalBytes,
  usedBytes,
}: {
  totalBytes: number;
  usedBytes: number;
}) {
  const usage = totalBytes > 0 ? usedBytes / totalBytes : 0;
  const usagePercent = Math.min(100, Math.max(0, usage * 100));

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          aria-label={`系统盘占用 ${formatPercent(usage)}`}
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={Math.round(usagePercent)}
          className="relative h-4 w-[55px] overflow-hidden rounded-full bg-border"
          role="progressbar"
        >
          <div
            className="h-full rounded-full bg-[var(--chart-3)] transition-all"
            style={{ width: `${usagePercent}%` }}
          />
        </div>
      </TooltipTrigger>
      <TooltipContent>
        <p>
          {formatBytes(usedBytes)} / {formatBytes(totalBytes)} (
          {formatPercent(usage)})
        </p>
      </TooltipContent>
    </Tooltip>
  );
}
