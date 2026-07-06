"use client";

import { cn } from "@repo/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type InstanceTabValue = "describe" | "logs";

const TAB_ITEMS: Array<{ value: InstanceTabValue; label: string }> = [
  { label: "部署", value: "describe" },
  { label: "日志", value: "logs" },
];

function buildHref(basePath: string, value: InstanceTabValue): string {
  if (value === "describe") {
    return basePath;
  }
  return `${basePath}/logs`;
}

function resolveActive(
  basePath: string,
  pathname: string | null
): InstanceTabValue {
  if (pathname?.endsWith("/logs") || pathname === `${basePath}/logs`) {
    return "logs";
  }
  return "describe";
}

export type InstanceTabsProps = {
  basePath: string;
};

export function InstanceTabs({ basePath }: InstanceTabsProps) {
  const pathname = usePathname();
  const active = resolveActive(basePath, pathname);
  return (
    <div
      className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground"
      data-slot="tabs-list"
      role="tablist"
    >
      {TAB_ITEMS.map((item) => {
        const isActive = item.value === active;
        return (
          <Link
            aria-selected={isActive}
            className={cn(
              "inline-flex h-7 items-center justify-center whitespace-nowrap rounded-md px-3 font-medium text-sm transition-all",
              isActive
                ? "bg-background text-foreground shadow"
                : "hover:text-foreground"
            )}
            data-state={isActive ? "active" : "inactive"}
            href={buildHref(basePath, item.value)}
            key={item.value}
            replace
            role="tab"
            scroll={false}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
