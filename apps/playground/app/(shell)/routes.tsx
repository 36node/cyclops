import { BookOpenIcon, BotIcon, CompassIcon, SettingsIcon } from "lucide-react";

import { applications } from "@/lib/fixtures";
import type { RouteItem } from "@/types/route";

export { findBreadcrumb } from "./breadcrumb";

/**
 * 演练场的静态路由：不做任何数据请求。
 * 只覆盖 资源 / 应用 / 设置，并新增 探索；跳过 监控 / 工具。
 */
export const routes: RouteItem[] = [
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
    children: applications.map((application) => ({
      title: application.name,
      href: `/applications/${application.id}`,
    })),
  },
  {
    title: "设置",
    icon: <SettingsIcon />,
    children: [
      {
        title: "应用设置",
        href: "/settings/applications",
      },
    ],
  },
  {
    title: "探索",
    icon: <CompassIcon />,
    href: "/explore",
  },
];
