import { getApplicationInstanceLogs } from "@/features/application";
import { InstanceNotFound, LogsView } from "@/features/application/instance";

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
  const result = await getApplicationInstanceLogs({
    appId,
    instanceName,
    serviceName,
  });
  const basePath = `/applications/${appId}/services/${serviceName}/instances/${instanceName}`;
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
