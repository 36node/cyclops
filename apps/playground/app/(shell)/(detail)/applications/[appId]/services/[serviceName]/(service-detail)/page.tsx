import { notFound } from "next/navigation";

import { ServiceDescribeCard } from "@/components/service/service-describe-card";
import {
  buildServiceDescribe,
  getApplication,
  getApplicationConfig,
} from "@/lib/fixtures";

type PageProps = {
  params: Promise<{
    appId: string;
    serviceName: string;
  }>;
};

export default async function ApplicationServiceDescribePage({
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
  const config = getApplicationConfig(appId);
  const text = buildServiceDescribe({
    appId,
    namespace: config?.namespace,
    service,
  });

  return (
    <ServiceDescribeCard
      basePath={basePath}
      serviceName={serviceName}
      text={text}
    />
  );
}
