import type { ReactNode } from "react";

import { requireAdminPage } from "@/lib/viewer";

/** 集群监控下的页面只给管理员，直接访问地址也一样 */
export default async function AdminOnlyLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireAdminPage();
  return children;
}
