import type { RouteItem } from "@/types/route";

type BreadcrumbResult = {
  parent?: string;
  /** 上一级能点回去时的地址 */
  parentHref?: string;
  current: string;
};

/** 集群监控下不在菜单里的页面，只有管理员能进 */
const adminDetailBreadcrumbs: [string, BreadcrumbResult][] = [
  ["/monitoring", { parent: "集群监控", current: "监控" }],
  ["/deploy/environments", { parent: "集群监控", current: "接入" }],
  ["/deploy/apps", { parent: "集群监控", current: "用 .cyclops/ 发布的应用" }],
];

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

export function findBreadcrumb(
  pathname: string,
  routes: RouteItem[],
  isAdmin: boolean
): BreadcrumbResult {
  if (pathname === "/apps/new") {
    return { parent: "应用管理", parentHref: "/apps", current: "新建应用" };
  }

  for (const route of routes) {
    const child = route.children?.find((item) => matchesRoute(pathname, item));
    if (child) {
      return {
        parent: route.title,
        parentHref: route.href === "/clusters" ? undefined : route.href,
        current: child.title,
      };
    }

    if (matchesRoute(pathname, route)) {
      return { current: route.title };
    }
  }

  if (pathname === "/tokens") {
    return { parent: "我的账户", current: "访问令牌" };
  }

  // 普通账号打开这些地址看到的是 404，面包屑不能露出页面名
  const detail = isAdmin
    ? adminDetailBreadcrumbs.find(([prefix]) => pathname.startsWith(prefix))
    : undefined;
  return detail?.[1] ?? { current: "首页" };
}
