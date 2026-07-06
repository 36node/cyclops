import { notFound } from "next/navigation";

import { ServiceLogsCard } from "@/components/service/service-logs-card";
import { buildServiceLogs, getApplication } from "@/lib/fixtures";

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
  const application = getApplication(appId);
  const service = application?.services.find(
    (item) => item.name === serviceName
  );

  if (!(application && service)) {
    notFound();
  }

  const basePath = `/applications/${appId}/services/${serviceName}`;
  const lines = buildServiceLogs({
    instances: service.instances,
    serviceName,
  });

  return (
    <ServiceLogsCard
      basePath={basePath}
      lines={lines}
      serviceName={serviceName}
    />
  );
}
