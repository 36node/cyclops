import { PageHeader } from "@/components/page-header";
import { getRepos } from "@/lib/fixtures";
import { ContainerRepoTable } from "./components/data-table";

type ContainerPageProps = {
  readonly params: Promise<{
    readonly name: string;
  }>;
};

export default async function ContainerPage({ params }: ContainerPageProps) {
  const { name } = await params;
  const repos = getRepos(name);

  return (
    <div>
      <PageHeader
        back
        backClassName="text-muted-foreground"
        title={`${name}的镜像`}
      />
      <ContainerRepoTable data={repos} />
    </div>
  );
}
