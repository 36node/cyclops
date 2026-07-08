"use client";

import type { LogEntry, LogQueryMode } from "@/features/application";
import { ApplicationLogsView } from "@/features/application/logs/logs-view";

export type ServiceLogsViewProps = {
  appId: string;
  basePath: string;
  serviceName: string;
  initialEntries: LogEntry[];
  initialLastNs: string | null;
  initialMode: LogQueryMode;
};

export function ServiceLogsView({
  appId,
  basePath,
  serviceName,
  initialEntries,
  initialLastNs,
  initialMode,
}: ServiceLogsViewProps) {
  return (
    <ApplicationLogsView
      appId={appId}
      basePath={basePath}
      downloadName={serviceName}
      downloadUrl={`/api/applications/${encodeURIComponent(appId)}/services/${encodeURIComponent(serviceName)}/logs/download`}
      emptyText="暂无服务日志"
      initialEntries={initialEntries}
      initialLastNs={initialLastNs}
      initialMode={initialMode}
      refreshAriaLabel="刷新服务日志"
      scope={{ serviceName, type: "service" }}
    />
  );
}
