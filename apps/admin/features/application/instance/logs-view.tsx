"use client";

import type { LogEntry, LogQueryMode } from "@/features/application";
import { ApplicationLogsView } from "@/features/application/logs/logs-view";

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
  initialMode,
}: LogsViewProps) {
  return (
    <ApplicationLogsView
      appId={appId}
      basePath={basePath}
      downloadName={instanceName}
      emptyText="暂无实例日志"
      initialEntries={initialEntries}
      initialLastNs={initialLastNs}
      initialMode={initialMode}
      refreshAriaLabel="刷新实例日志"
      scope={{ instanceName, serviceName, type: "instance" }}
    />
  );
}
