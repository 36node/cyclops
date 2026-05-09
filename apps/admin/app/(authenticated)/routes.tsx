import { BookOpenIcon, BotIcon, CctvIcon } from "lucide-react";

import type { RouteItem } from "@/types/route";

export const routes: RouteItem[] = [
  {
    title: "监控",
    icon: <CctvIcon />,
    children: [
      { title: "概览", href: "/monitoring/glance" },
      { title: "告警", href: "/monitoring/alerts" },
      { title: "节点", href: "/monitoring/nodes" },
      { title: "存储", href: "/monitoring/storages" },
    ],
  },
  {
    title: "资源",
    icon: <BookOpenIcon />,
    children: [
      {
        title: "仓库",
        href: "/resources/container-project",
      },
    ],
  },
  {
    title: "应用",
    icon: <BotIcon />,
    href: "/applications/placeholder",
    detailPrefixes: ["/applications/"],
  },
];

type BreadcrumbResult = { parent?: string; current: string };

const detailBreadcrumbs: [string, BreadcrumbResult][] = [
  ["/container-project", { parent: "资源", current: "仓库" }],
];

/**
 * 检查路径是否匹配路由（精确匹配、前缀匹配或详情页前缀匹配）
 */
function matchesRoute(pathname: string, route: RouteItem): boolean {
  if (
    route.href &&
    (pathname === route.href || pathname.startsWith(`${route.href}/`))
  ) {
    return true;
  }
  if (route.detailPrefixes?.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }
  return false;
}

function breadcrumbFromSidebarRoutes(
  pathname: string
): BreadcrumbResult | null {
  for (const route of routes) {
    if (matchesRoute(pathname, route)) {
      return { current: route.title };
    }

    if (route.children) {
      for (const child of route.children) {
        if (matchesRoute(pathname, child)) {
          return { parent: route.title, current: child.title };
        }
      }
    }
  }
  return null;
}

function breadcrumbFromDetailPrefixes(
  pathname: string
): BreadcrumbResult | null {
  for (const [prefix, breadcrumb] of detailBreadcrumbs) {
    if (pathname.startsWith(prefix)) {
      return breadcrumb;
    }
  }
  return null;
}

/**
 * 根据路径查找面包屑（纯展示，与侧边栏菜单结构一致）
 * 最多两级：主菜单 > 子菜单
 */
export function findBreadcrumb(pathname: string): BreadcrumbResult {
  return (
    breadcrumbFromSidebarRoutes(pathname) ??
    breadcrumbFromDetailPrefixes(pathname) ?? { current: "首页" }
  );
}
