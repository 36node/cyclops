import { InterceptedWrapper } from "@repo/ui";
import type { ReactNode } from "react";

import { InstanceDetailShell } from "@/components/instance/instance-detail-shell";

type LayoutProps = {
  children: ReactNode;
  params: Promise<{
    appId: string;
    serviceName: string;
    instanceName: string;
  }>;
};

export default async function InterceptedApplicationInstanceDetailLayout({
  children,
  params,
}: LayoutProps) {
  const { appId, instanceName, serviceName } = await params;
  return (
    <InterceptedWrapper
      pathPrefix={`/applications/${appId}/services/${serviceName}/instances/`}
      stretch
    >
      <InstanceDetailShell instanceName={instanceName}>
        {children}
      </InstanceDetailShell>
    </InterceptedWrapper>
  );
}
