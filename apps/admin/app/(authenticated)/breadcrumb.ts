import type { RouteItem } from "@/types/route";

type BreadcrumbResult = { parent?: string; current: string };

const detailBreadcrumbs: [string, BreadcrumbResult][] = [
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
  routes: RouteItem[]
): BreadcrumbResult {
  for (const route of routes) {
    for (const child of route.children ?? []) {
      if (matchesRoute(pathname, child)) {
        return { parent: route.title, current: child.title };
      }
    }

    if (matchesRoute(pathname, route)) {
      return { current: route.title };
    }
  }

  for (const [prefix, breadcrumb] of detailBreadcrumbs) {
    if (pathname.startsWith(prefix)) {
      return breadcrumb;
    }
  }

  return { current: "首页" };
}
