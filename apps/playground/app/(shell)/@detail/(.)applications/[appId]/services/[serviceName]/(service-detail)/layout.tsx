import { InterceptedWrapper } from "@repo/ui";
import type { ReactNode } from "react";

import { ServiceDetailShell } from "@/components/service/service-detail-shell";

type LayoutProps = {
  children: ReactNode;
  params: Promise<{
    appId: string;
    serviceName: string;
  }>;
};

export default async function InterceptedApplicationServiceDetailLayout({
  children,
  params,
}: LayoutProps) {
  const { appId, serviceName } = await params;
  return (
    <InterceptedWrapper
      pathPrefix={`/applications/${appId}/services/${serviceName}`}
      stretch
    >
      <ServiceDetailShell serviceName={serviceName}>
        {children}
      </ServiceDetailShell>
    </InterceptedWrapper>
  );
}
