import type { ReactNode } from "react";

import { PageHeader } from "@/components/page-header";

export type ServiceDetailShellProps = {
  serviceName: string;
  children: ReactNode;
};

export function ServiceDetailShell({
  children,
  serviceName,
}: ServiceDetailShellProps) {
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        back
        backClassName="text-muted-foreground"
        title={serviceName}
        titleClassName="text-base"
      />
      {children}
    </div>
  );
}
