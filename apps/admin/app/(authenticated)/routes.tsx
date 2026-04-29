import { BotIcon, ChartLineIcon, DockIcon } from "lucide-react";

import type { RouteItem } from "@/types/route";

export const routes: RouteItem[] = [
  {
    title: "监控",
    icon: <ChartLineIcon />,
    children: [
      { title: "概览", href: "/monitoring/glance" },
      { title: "告警", href: "/monitoring/alerts" },
      { title: "节点", href: "/monitoring/nodes" },
      { title: "存储", href: "/monitoring/storages" },
    ],
  },
  {
    title: "资源",
    icon: <DockIcon />,
    children: [
      { title: "容器镜像仓库", href: "/resources/container-registry" },
    ],
  },
  {
    title: "应用",
    icon: <BotIcon />,
    href: "/applications/placeholder",
    detailPrefixes: ["/applications/"],
  },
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

/**
 * 根据路径查找面包屑（纯展示，与侧边栏菜单结构一致）
 * 最多两级：主菜单 > 子菜单
 */
export function findBreadcrumb(pathname: string): {
  parent?: string;
  current: string;
} {
  for (const route of routes) {
    // 顶级菜单匹配
    if (matchesRoute(pathname, route)) {
      return { current: route.title };
    }
    // 子菜单匹配
    if (route.children) {
      for (const child of route.children) {
        if (matchesRoute(pathname, child)) {
          return { parent: route.title, current: child.title };
        }
      }
    }
  }

  return { current: "首页" };
}
