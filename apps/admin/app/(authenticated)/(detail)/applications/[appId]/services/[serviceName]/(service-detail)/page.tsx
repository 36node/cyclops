import { getApplicationServiceDescribe } from "@/features/application";
import {
  ServiceDescribeCard,
  ServiceNotFound,
} from "@/features/application/service";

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
  const describe = await getApplicationServiceDescribe({
    appId,
    serviceName,
  });
  const basePath = `/applications/${appId}/services/${serviceName}`;
  if (!describe) {
    return <ServiceNotFound basePath={basePath} />;
  }
  return (
    <ServiceDescribeCard
      basePath={basePath}
      serviceName={serviceName}
      text={describe.text}
    />
  );
}
