"use client";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@repo/ui";
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import type { RouteItem } from "@/types/route";
import { NavUser } from "./nav-user";
import { SidebarLogo } from "./sidebar-logo";

// 模拟用户数据，后续可从 session 获取
const mockUser = {
  name: "产品经理",
  email: "pm@cyclops.com",
  avatar: "",
};

function SidebarMenuContent({ items }: { items: RouteItem[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, setOpen, isMobile } = useSidebar();
  const isCollapsed = state === "collapsed";

  const isRouteActive = (item: RouteItem) =>
    Boolean(
      (item.href &&
        (pathname === item.href || pathname.startsWith(`${item.href}/`))) ||
        item.detailPrefixes?.some((prefix) => pathname.startsWith(prefix))
    );

  // 处理收缩状态下点击有子菜单的父级菜单
  const handleCollapsedMenuClick = (item: RouteItem) => {
    if (item.children && item.children.length > 0) {
      // 找到第一个有 href 的子菜单
      const firstChild = item.children.find((child) => child.href);
      if (firstChild?.href) {
        router.push(firstChild.href);
        // PC 端展开侧边栏，手机端不自动展开
        if (!isMobile) {
          setOpen(true);
        }
      }
    }
  };

  return (
    <SidebarMenu>
      {items.map((item) => {
        // 有子菜单的情况
        if (item.children) {
          const isParentActive = item.children.some(isRouteActive);

          return (
            <Collapsible
              asChild
              className="group/collapsible"
              defaultOpen={isParentActive}
              key={item.title}
            >
              <SidebarMenuItem>
                <CollapsibleTrigger asChild>
                  <SidebarMenuButton
                    onClick={
                      isCollapsed
                        ? () => handleCollapsedMenuClick(item)
                        : undefined
                    }
                    tooltip={item.title}
                  >
                    {item.icon}
                    <span>{item.title}</span>
                    <ChevronRightIcon className="ml-auto size-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                  </SidebarMenuButton>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarMenuSub>
                    {item.children.map((subItem) => {
                      if (!subItem.href) {
                        return null;
                      }
                      const isActive = isRouteActive(subItem);

                      return (
                        <SidebarMenuSubItem key={subItem.title}>
                          <SidebarMenuSubButton asChild isActive={isActive}>
                            <Link href={subItem.href} prefetch={false}>
                              <span>{subItem.title}</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      );
                    })}
                  </SidebarMenuSub>
                </CollapsibleContent>
              </SidebarMenuItem>
            </Collapsible>
          );
        }

        // 无子菜单的情况
        const isActive = isRouteActive(item);

        return (
          <SidebarMenuItem key={item.title}>
            <SidebarMenuButton
              asChild
              isActive={!!isActive}
              tooltip={item.title}
            >
              <Link href={item.href || "#"} prefetch={false}>
                {item.icon}
                <span>{item.title}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

type AppSidebarProps = {
  routes: RouteItem[];
};

export function AppSidebar({ routes }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarLogo />
      </SidebarHeader>
      <SidebarContent className="scrollbar-custom">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenuContent items={routes} />
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={mockUser} />
      </SidebarFooter>
    </Sidebar>
  );
}
