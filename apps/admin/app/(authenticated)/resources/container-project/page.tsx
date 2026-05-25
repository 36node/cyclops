import { listProjects } from "@repo/services/container";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { ContainerProjectTable } from "./components/data-table";

export const metadata: Metadata = {
  title: "运维管理系统 - 资源 - 仓库",
  description: "运维管理系统资源仓库页面",
};

export default async function ContainerProjectPage() {
  const projects = await listProjects();

  return (
    <>
      <PageHeader title="仓库信息" />
      <ContainerProjectTable data={projects} />
    </>
  );
}
