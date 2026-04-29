"use client";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  ModeToggle,
  SidebarTrigger,
} from "@repo/ui";
import { usePathname } from "next/navigation";

import { findBreadcrumb } from "@/app/(authenticated)/routes";

export function Header() {
  const pathname = usePathname();
  const breadcrumb = findBreadcrumb(pathname);

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b px-4 transition-[height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 md:h-16">
      <div className="flex items-center gap-2">
        <SidebarTrigger className="-ml-1" />
        <div
          style={{
            width: "1px",
            height: "16px",
            backgroundColor: "#E4E4E7",
            flexShrink: 0,
            marginLeft: "2px",
            marginRight: "8px",
          }}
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
        <ModeToggle />
      </div>
    </header>
  );
}
