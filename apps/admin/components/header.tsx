"use client";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  ModeToggle,
  Separator,
  SidebarTrigger,
} from "@repo/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { findBreadcrumb } from "@/app/(authenticated)/breadcrumb";
import type { RouteItem } from "@/types/route";
import {
  type EnvironmentOption,
  EnvironmentSwitcher,
} from "./environment-switcher";

type HeaderProps = {
  routes: RouteItem[];
  environments: EnvironmentOption[];
  isAdmin: boolean;
  /** 监控页面可选的集群；只有一个集群（不按集群查询）时为空 */
  monitoringClusters: EnvironmentOption[];
};

export function Header({
  routes,
  environments,
  isAdmin,
  monitoringClusters,
}: HeaderProps) {
  const pathname = usePathname();
  const breadcrumb = findBreadcrumb(pathname, routes, isAdmin);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b px-6">
      <div className="flex items-center gap-4">
        <SidebarTrigger className="-ml-1" />
        <Separator
          className="w-px data-[orientation=vertical]:h-5"
          orientation="vertical"
        />
        <Breadcrumb>
          <BreadcrumbList className="gap-2 text-sm sm:gap-2">
            {breadcrumb.parent && (
              <>
                <BreadcrumbItem>
                  {breadcrumb.parentHref ? (
                    <BreadcrumbLink asChild>
                      <Link href={breadcrumb.parentHref}>
                        {breadcrumb.parent}
                      </Link>
                    </BreadcrumbLink>
                  ) : (
                    <span>{breadcrumb.parent}</span>
                  )}
                </BreadcrumbItem>
                <li aria-hidden="true" className="text-muted-foreground">
                  ›
                </li>
              </>
            )}
            <BreadcrumbItem>
              <BreadcrumbPage className="font-medium">
                {breadcrumb.current}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="flex items-center gap-2">
        {pathname.startsWith("/deploy/apps") && (
          <EnvironmentSwitcher environments={environments} />
        )}
        {pathname.startsWith("/monitoring") && (
          <EnvironmentSwitcher environments={monitoringClusters} />
        )}
        <ModeToggle />
      </div>
    </header>
  );
}
