import { LogsCard } from "@/components/instance/logs-card";
import { buildInstanceLogs } from "@/lib/fixtures";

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
  const lines = buildInstanceLogs({ instanceName, serviceName });

  return (
    <LogsCard basePath={basePath} instanceName={instanceName} lines={lines} />
  );
}
