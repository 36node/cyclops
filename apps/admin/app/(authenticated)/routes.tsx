import { BookOpenIcon, BotIcon, CctvIcon } from "lucide-react";

import { listApplications } from "@/features/application";
import type { RouteItem } from "@/types/route";

export { findBreadcrumb } from "./breadcrumb";

const staticRoutes: RouteItem[] = [
  {
    title: "监控",
    icon: <CctvIcon />,
    children: [
      { title: "概览", href: "/monitoring/glance" },
      { title: "警报", href: "/monitoring/alerts" },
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
    detailPrefixes: ["/applications/"],
  },
];

export async function getRoutes(): Promise<RouteItem[]> {
  const applications = await listApplications();

  if (!applications.length) {
    return staticRoutes.filter((route) => route.title !== "应用");
  }

  return staticRoutes.map((route) => {
    if (route.title !== "应用") {
      return route;
    }

    return {
      ...route,
      children: applications.map((application) => ({
        title: application.name,
        href: `/applications/${application.site}`,
      })),
    };
  });
}
