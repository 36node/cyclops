import type { ReactNode } from "react";

import { ServiceDetailShell } from "@/components/service/service-detail-shell";

type LayoutProps = {
  children: ReactNode;
  params: Promise<{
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
