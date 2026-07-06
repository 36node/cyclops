import { DescribeCard } from "@/components/instance/describe-card";
import { buildInstanceDescribe } from "@/lib/fixtures";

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
  const basePath = `/applications/${appId}/services/${serviceName}/instances/${instanceName}`;
  const text = buildInstanceDescribe({ appId, instanceName, serviceName });

  return (
    <DescribeCard basePath={basePath} instanceName={instanceName} text={text} />
  );
}
