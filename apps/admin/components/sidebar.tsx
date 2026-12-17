"use client";

import type { User } from "@repo/services/auth";
import {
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
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import type { RouteItem } from "@/types/route";
import { NavUser } from "./nav-user";
import { SidebarResizeHandle } from "./resizable-sidebar";
import { SidebarLogo } from "./sidebar-logo";

const STATUS_DOT = {
  ok: "bg-green-600",
  warn: "bg-yellow-500",
  bad: "bg-red-600",
  off: "bg-muted-foreground/40",
} as const;

/** 一级菜单：34px 高，选不选中都是 500 */
const TOP_ITEM = "h-[34px] font-medium";

/** 展开时标题只负责分组，折叠时点图标展开，方便访问子项和加号。 */
function GroupLabel({ item }: { item: RouteItem }) {
  const { isMobile, setOpen, state } = useSidebar();
  if (!isMobile && state === "collapsed") {
    return (
      <SidebarMenuButton
        aria-label={`展开${item.title}`}
        className={TOP_ITEM}
        onClick={() => setOpen(true)}
        tooltip={item.title}
        type="button"
      >
        {item.icon}
      </SidebarMenuButton>
    );
  }
  return (
    <SidebarMenuButton asChild className={cn(TOP_ITEM, "pointer-events-none")}>
      <div>
        {item.icon}
        <span>{item.title}</span>
      </div>
    </SidebarMenuButton>
  );
}

function StatusDot({
  item,
  className,
}: {
  item: RouteItem;
  className?: string;
}) {
  if (!item.status) {
    return null;
  }
  return (
    <span
      aria-label={item.statusText}
      className={cn(
        "size-2 shrink-0 rounded-full",
        STATUS_DOT[item.status],
        className
      )}
      role="img"
      title={item.statusText}
    />
  );
}

/** 按集群显示的页面：在它们之间切换时保留当前选的集群（URL 的 env 参数） */
const CLUSTER_AWARE_PREFIXES = ["/monitoring", "/deploy/apps"];

function SidebarMenuContent({ items }: { items: RouteItem[] }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const closeMobile = () => setOpenMobile(false);
  const cluster = useSearchParams().get("env");
  const withCluster = (href: string) =>
    cluster && CLUSTER_AWARE_PREFIXES.some((prefix) => href.startsWith(prefix))
      ? `${href}?env=${encodeURIComponent(cluster)}`
      : href;

  const isRouteActive = (item: RouteItem) =>
    Boolean(
      (item.href &&
        (pathname === item.href || pathname.startsWith(`${item.href}/`))) ||
        item.detailPrefixes?.some((prefix) => pathname.startsWith(prefix))
    );

  return (
    <SidebarMenu className="gap-0.5">
      {items.map((item, index) => {
        // 集群监控、应用管理的子项一直展开
        if (item.children && item.href) {
          // 在这个菜单下、但不是哪个子项的页面（如 /apps/new）也算在父项上
          const exact =
            pathname === item.href ||
            (pathname.startsWith(`${item.href}/`) &&
              !item.children.some(isRouteActive));
          return (
            <SidebarMenuItem
              className={index > 0 ? "mt-2.5" : undefined}
              key={item.title}
            >
              {item.nonInteractive ? (
                <GroupLabel item={item} />
              ) : (
                <SidebarMenuButton
                  asChild
                  className={TOP_ITEM}
                  isActive={exact}
                  tooltip={item.title}
                >
                  <Link
                    href={item.href}
                    onNavigate={closeMobile}
                    prefetch={false}
                  >
                    {item.icon}
                    <span>{item.title}</span>
                  </Link>
                </SidebarMenuButton>
              )}
              {item.action}
              {item.children.length > 0 && (
                <SidebarMenuSub className="mr-0 gap-0.5 py-0 pr-0">
                  {item.children.map((subItem) => (
                    <SidebarMenuSubItem key={subItem.href ?? subItem.title}>
                      <SidebarMenuSubButton
                        asChild
                        className="h-8 data-[active=true]:font-semibold"
                        isActive={isRouteActive(subItem)}
                      >
                        <Link
                          href={subItem.href ?? "#"}
                          onNavigate={closeMobile}
                          prefetch={false}
                          title={subItem.title}
                        >
                          <span className="truncate">{subItem.title}</span>
                          {subItem.note && (
                            <span
                              className="ml-auto max-w-[45%] shrink-0 truncate rounded bg-[#ededed] px-1.5 font-mono font-normal text-[11px] text-neutral-600 leading-[18px] dark:bg-neutral-800 dark:text-neutral-300"
                              title={subItem.note}
                            >
                              {subItem.note}
                            </span>
                          )}
                          <StatusDot
                            className={subItem.note ? undefined : "ml-auto"}
                            item={subItem}
                          />
                        </Link>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  ))}
                </SidebarMenuSub>
              )}
            </SidebarMenuItem>
          );
        }

        // 无子菜单的情况
        const isActive = isRouteActive(item);

        return (
          <SidebarMenuItem
            className={index > 0 ? "mt-2.5" : undefined}
            key={item.title}
          >
            <SidebarMenuButton
              asChild
              className={TOP_ITEM}
              isActive={!!isActive}
              tooltip={item.title}
            >
              <Link
                href={withCluster(item.href || "#")}
                onNavigate={closeMobile}
                prefetch={false}
              >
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
  /** 管理员还是普通用户，显示在底部用户名下面 */
  isAdmin: boolean;
};

export function AppSidebar({ routes, user, isAdmin }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-3 pt-3 group-data-[collapsible=icon]:px-2">
        <SidebarLogo />
      </SidebarHeader>
      <SidebarContent className="scrollbar-custom">
        <SidebarGroup className="px-3 group-data-[collapsible=icon]:px-2">
          <SidebarGroupContent>
            <SidebarMenuContent items={routes} />
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="px-3 group-data-[collapsible=icon]:px-2">
        <NavUser isAdmin={isAdmin} user={user} />
      </SidebarFooter>
      <SidebarResizeHandle />
    </Sidebar>
  );
}
