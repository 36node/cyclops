"use client";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  ModeToggle,
  Separator,
  SidebarTrigger,
} from "@repo/ui";
import { usePathname } from "next/navigation";

import { findBreadcrumb } from "@/app/(shell)/breadcrumb";
import type { RouteItem } from "@/types/route";

type HeaderProps = {
  routes: RouteItem[];
};

export function Header({ routes }: HeaderProps) {
  const pathname = usePathname();
  const breadcrumb = findBreadcrumb(pathname, routes);

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b px-4 transition-[height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 md:h-16">
      <div className="flex items-center gap-4">
        <SidebarTrigger className="-ml-1" />
        <Separator
          className="w-px data-[orientation=vertical]:h-5"
          orientation="vertical"
        />
        <Breadcrumb>
          <BreadcrumbList>
            {breadcrumb.parent && (
              <>
                <BreadcrumbItem>
                  <span>{breadcrumb.parent}</span>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
              </>
            )}
            <BreadcrumbItem>
              <BreadcrumbPage>{breadcrumb.current}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="flex items-center gap-2">
        <span className="rounded-md border border-dashed px-2 py-0.5 text-muted-foreground text-xs">
          设计稿 · 模拟数据
        </span>
        <ModeToggle />
      </div>
    </header>
  );
}
