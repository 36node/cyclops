import { getApplicationServiceLogs } from "@/features/application";
import { LogsErrorState } from "@/features/application/logs/logs-error-state";
import {
  ServiceLogsView,
  ServiceNotFound,
} from "@/features/application/service";

type PageProps = {
  params: Promise<{
    appId: string;
    serviceName: string;
  }>;
};

export default async function ApplicationServiceLogsPage({
  params,
}: PageProps) {
  const { appId, serviceName } = await params;
  const basePath = `/applications/${appId}/services/${serviceName}`;
  let result: Awaited<ReturnType<typeof getApplicationServiceLogs>>;
  try {
    result = await getApplicationServiceLogs({
      appId,
      serviceName,
    });
  } catch (error) {
    console.error("[ApplicationServiceLogsPage] load logs failed", error);
    return (
      <LogsErrorState
        basePath={basePath}
        message="加载服务日志失败，请稍后重试"
      />
    );
  }

  if (!result) {
    return <ServiceNotFound basePath={basePath} />;
  }
  const { entries, lastNs, mode } = result;

  return (
    <ServiceLogsView
      appId={appId}
      basePath={basePath}
      initialEntries={entries}
      initialLastNs={lastNs}
      initialMode={mode}
      serviceName={serviceName}
    />
  );
}
