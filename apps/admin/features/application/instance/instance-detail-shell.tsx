import type { ReactNode } from "react";

import { PageHeader } from "@/components/page-header";

export type InstanceDetailShellProps = {
  instanceName: string;
  children: ReactNode;
};

export function InstanceDetailShell({
  instanceName,
  children,
}: InstanceDetailShellProps) {
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        back
        backClassName="text-muted-foreground"
        title={instanceName}
        titleClassName="text-base"
      />
      {children}
    </div>
  );
}
