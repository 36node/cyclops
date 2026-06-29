import { isWritableProject, listRepos } from "@repo/services/container";

import { PageHeader } from "@/components/page-header";
import { ContainerRepoTable } from "./components/data-table";
import { searchSchema } from "./components/schema";

type ContainerPageProps = {
  readonly params: Promise<{
    readonly name: string;
  }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ContainerPage({
  params,
  searchParams,
}: ContainerPageProps) {
  const { name } = await params;
  const { page, size, ...filter } = searchSchema.parse(await searchParams);

  const [projectMeta, { total, data: repos }] = await Promise.all([
    isWritableProject(name),
    listRepos(name, { page, size, ...filter }),
  ]);

  const readonly = !projectMeta;
  const maxSize = process.env.UPLOAD_SIZE_LIMIT;

  return (
    <div>
      <PageHeader
        back
        backClassName="text-muted-foreground"
        title={`${name}的镜像`}
      />
      <ContainerRepoTable
        data={repos}
        maxSize={maxSize}
        projectName={name}
        readonly={readonly}
        total={total}
      />
    </div>
  );
}
