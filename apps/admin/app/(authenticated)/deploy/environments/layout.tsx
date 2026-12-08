import type { ReactNode } from "react";

import { requireAdminPage } from "@/lib/viewer";

/**
 * 集群监控下的页面只给管理员，直接访问地址也一样。
 * layout 和 page 并行渲染，这里拦不住 page 查数据：每个 page 也要先调 requireAdminPage
 */
export default async function AdminOnlyLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireAdminPage();
  return children;
}
