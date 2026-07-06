import type { ReactNode } from "react";

import { InstanceTabs } from "./instance-tabs";

export type InstanceTabBarProps = {
  basePath: string;
  actions?: ReactNode;
};

export function InstanceTabBar({ basePath, actions }: InstanceTabBarProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <InstanceTabs basePath={basePath} />
      {actions ? (
        <div className="flex items-center gap-1">{actions}</div>
      ) : null}
    </div>
  );
}
