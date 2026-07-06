import { PageHeader } from "@/components/page-header";
import { getRepos, projects } from "@/lib/fixtures";
import { ContainerRepoTable } from "./components/data-table";

type ContainerPageProps = {
  readonly params: Promise<{
    readonly name: string;
  }>;
};

export default async function ContainerPage({ params }: ContainerPageProps) {
  const { name } = await params;
  const repos = getRepos(name);
  // Proxy cache 项目为只读（对齐 apps/admin 的 isWritableProject 判定）
  const project = projects.find((item) => item.name === name);
  const readonly = project?.type === "Proxy cache";

  return (
    <div>
      <PageHeader
        back
        backClassName="text-muted-foreground"
        title={`${name}的镜像`}
      />
      <ContainerRepoTable data={repos} projectName={name} readonly={readonly} />
    </div>
  );
}
