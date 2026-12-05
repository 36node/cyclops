import { cn } from "@repo/ui";
import Link from "next/link";

import { TABS_LIST, TABS_TRIGGER } from "@/components/design/styles";
import { CLUSTER_TABS, type ClusterTab, tabHref } from "../tabs";

/** 集群页的标签栏。每个 tab 是一个链接（?tab=），只加载当前 tab 的数据 */
export function TabBar({
  clusterId,
  current,
}: {
  clusterId: string;
  current: ClusterTab;
}) {
  return (
    <div className={cn(TABS_LIST, "mt-5 flex overflow-x-auto")} role="tablist">
      {CLUSTER_TABS.map(([id, label]) => (
        <Link
          aria-selected={id === current}
          className={cn(
            TABS_TRIGGER,
            "inline-flex items-center whitespace-nowrap px-0.5 text-sm hover:text-foreground"
          )}
          data-state={id === current ? "active" : "inactive"}
          href={tabHref(clusterId, id)}
          key={id}
          role="tab"
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
