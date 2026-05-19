import { getApplicationInstanceDescribe } from "@/features/application";
import {
  DescribeCard,
  InstanceNotFound,
} from "@/features/application/instance";

type PageProps = {
  params: Promise<{
    appId: string;
    serviceName: string;
    instanceName: string;
  }>;
};

export default async function ApplicationInstanceDescribePage({
  params,
}: PageProps) {
  const { appId, instanceName, serviceName } = await params;
  const describe = await getApplicationInstanceDescribe({
    appId,
    instanceName,
    serviceName,
  });
  const basePath = `/applications/${appId}/services/${serviceName}/instances/${instanceName}`;
  if (!describe) {
    return <InstanceNotFound basePath={basePath} />;
  }
  return (
    <DescribeCard
      basePath={basePath}
      instanceName={instanceName}
      text={describe.text}
    />
  );
}
