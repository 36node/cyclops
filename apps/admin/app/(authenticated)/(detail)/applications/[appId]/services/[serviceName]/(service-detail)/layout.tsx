import type { ReactNode } from "react";

import { ServiceDetailShell } from "@/features/application/service";

type LayoutProps = {
  children: ReactNode;
  params: Promise<{
    appId: string;
    serviceName: string;
  }>;
};

export default async function ApplicationServiceDetailLayout({
  children,
  params,
}: LayoutProps) {
  const { serviceName } = await params;
  return (
    <ServiceDetailShell serviceName={serviceName}>
      {children}
    </ServiceDetailShell>
  );
}
