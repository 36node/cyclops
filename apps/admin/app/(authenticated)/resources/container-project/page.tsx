import { listProjects } from "@repo/services/container";

import { PageHeader } from "@/components/page-header";
import { ContainerProjectTable } from "./components/data-table";

export default async function ContainerProjectPage() {
  const projects = await listProjects();

  return (
    <>
      <PageHeader title="仓库信息" />
      <ContainerProjectTable data={projects} />
    </>
  );
}
