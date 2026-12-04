"use client";

import type { User } from "@repo/services/auth";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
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
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { RouteItem } from "@/types/route";
import { NavUser } from "./nav-user";
import { SidebarLogo } from "./sidebar-logo";

const STATUS_DOT = {
  ok: "bg-green-600",
  bad: "bg-red-600",
  off: "bg-muted-foreground/40",
} as const;

/** 按集群显示的页面：在它们之间切换时保留当前选的集群（URL 的 env 参数） */
const CLUSTER_AWARE_PREFIXES = ["/monitoring", "/deploy/apps"];

function SidebarMenuContent({ items }: { items: RouteItem[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const cluster = useSearchParams().get("env");
  const withCluster = (href: string) =>
    cluster && CLUSTER_AWARE_PREFIXES.some((prefix) => href.startsWith(prefix))
      ? `${href}?env=${encodeURIComponent(cluster)}`
      : href;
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
        router.push(withCluster(firstChild.href));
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
        // 自己能点、下面还列着子项的菜单（集群监控、应用管理）：子项一直展开
        if (item.children && item.href) {
          const exact = pathname === item.href;
          return (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton asChild isActive={exact} tooltip={item.title}>
                <Link href={item.href} prefetch={false}>
                  {item.icon}
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
              {item.children.length > 0 && (
                <SidebarMenuSub>
                  {item.children.map((subItem) => (
                    <SidebarMenuSubItem key={subItem.href ?? subItem.title}>
                      <SidebarMenuSubButton
                        asChild
                        isActive={isRouteActive(subItem)}
                      >
                        <Link href={subItem.href ?? "#"} prefetch={false}>
                          {subItem.status && (
                            <span
                              aria-label={subItem.statusText}
                              className={cn(
                                "size-1.5 shrink-0 rounded-full",
                                STATUS_DOT[subItem.status]
                              )}
                              role="img"
                              title={subItem.statusText}
                            />
                          )}
                          <span className="truncate">{subItem.title}</span>
                          {subItem.note && (
                            <span className="ml-auto shrink-0 text-muted-foreground text-xs">
                              {subItem.note}
                            </span>
                          )}
                        </Link>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  ))}
                </SidebarMenuSub>
              )}
            </SidebarMenuItem>
          );
        }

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
                            <Link
                              href={withCluster(subItem.href)}
                              prefetch={false}
                            >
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
              <Link href={withCluster(item.href || "#")} prefetch={false}>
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
  user: User;
};

export function AppSidebar({ routes, user }: AppSidebarProps) {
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
        <NavUser user={user} />
      </SidebarFooter>
    </Sidebar>
  );
}
