import { getApplicationInstanceLogs } from "@/features/application";
import { InstanceNotFound, LogsView } from "@/features/application/instance";
import { LogsErrorState } from "@/features/application/logs/logs-error-state";

type PageProps = {
  params: Promise<{
    appId: string;
    serviceName: string;
    instanceName: string;
  }>;
};

export default async function ApplicationInstanceLogsPage({
  params,
}: PageProps) {
  const { appId, instanceName, serviceName } = await params;
  const basePath = `/applications/${appId}/services/${serviceName}/instances/${instanceName}`;
  let result: Awaited<ReturnType<typeof getApplicationInstanceLogs>>;
  try {
    result = await getApplicationInstanceLogs({
      appId,
      instanceName,
      serviceName,
    });
  } catch (error) {
    console.error("[ApplicationInstanceLogsPage] load logs failed", error);
    return (
      <LogsErrorState
        basePath={basePath}
        message="加载实例日志失败，请稍后重试"
      />
    );
  }

  if (!result) {
    return <InstanceNotFound basePath={basePath} />;
  }
  const { entries, lastNs, mode } = result;

  return (
    <LogsView
      appId={appId}
      basePath={basePath}
      initialEntries={entries}
      initialLastNs={lastNs}
      initialMode={mode}
      instanceName={instanceName}
      serviceName={serviceName}
    />
  );
}
