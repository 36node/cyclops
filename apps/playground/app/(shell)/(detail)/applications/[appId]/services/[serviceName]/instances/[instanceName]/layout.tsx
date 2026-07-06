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

export default async function ApplicationInstanceDetailLayout({
  children,
  params,
}: LayoutProps) {
  const { instanceName } = await params;
  return (
    <InstanceDetailShell instanceName={instanceName}>
      {children}
    </InstanceDetailShell>
  );
}
