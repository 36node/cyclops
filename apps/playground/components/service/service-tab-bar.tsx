import type { ReactNode } from "react";

import { ServiceTabs } from "./service-tabs";

export type ServiceTabBarProps = {
  basePath: string;
  actions?: ReactNode;
};

export function ServiceTabBar({ actions, basePath }: ServiceTabBarProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <ServiceTabs basePath={basePath} />
      {actions ? (
        <div className="flex items-center gap-1">{actions}</div>
      ) : null}
    </div>
  );
}
