"use client";

import {
  cn,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@repo/ui";
import { GalleryVerticalEnd } from "lucide-react";

export function SidebarLogo() {
  const { open } = useSidebar();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          className="cursor-default hover:bg-transparent data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
          size="lg"
        >
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-primary-foreground">
            <GalleryVerticalEnd className="size-4 text-sidebar-primary-foreground" />
          </div>
          <div
            className={cn(
              "grid flex-1 text-left text-sm leading-tight",
              !open && "hidden"
            )}
          >
            <span className="truncate font-semibold">运维管理系统</span>
            <span className="truncate text-muted-foreground text-xs">
              36node
            </span>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
