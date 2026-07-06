import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { projects } from "@/lib/fixtures";
import { ContainerProjectTable } from "./components/data-table";

export const metadata: Metadata = {
  title: "设计演练场 - 资源 - 仓库",
  description: "运维管理系统资源仓库页面（模拟数据）",
};

export default function ContainerProjectPage() {
  return (
    <>
      <PageHeader title="仓库信息" />
      <ContainerProjectTable data={projects} />
    </>
  );
}
