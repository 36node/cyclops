import {
  listDeploymentTargets,
  listEnvironments,
  listReleases,
} from "@repo/services/deploy";

import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";
import { AppsMatrix } from "./components/apps-matrix";
import { DeployDialog } from "./components/deploy-dialog";
import { TargetsTable } from "./components/targets-table";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 部署 - 应用",
});

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ env?: string }> };

export default async function DeployAppsPage({ searchParams }: PageProps) {
  // layout 和 page 并行渲染：只在 layout 里拦，page 查到的数据仍会进响应
  await requireAdminPage();
  const { env } = await searchParams;
  const [environments, releases, rows] = await Promise.all([
    listEnvironments(),
    listReleases(),
    listDeploymentTargets(env ? { environmentId: env } : {}),
  ]);

  return (
    <>
      <AutoRefresh intervalMs={5000} />
      <PageHeader
        extra={
          <DeployDialog
            defaultEnvironmentId={env}
            environments={environments}
            releases={releases}
          />
        }
        subTitle={env ? `集群 ${env}` : "全部集群"}
        title="应用部署"
      />
      {/* 多个集群又没有选时，先给一张「应用 × 集群」的总表，下面是每个实例的明细和操作 */}
      {!env && environments.length > 1 && (
        <AppsMatrix
          clusters={environments.map(({ id, online }) => ({ id, online }))}
          rows={rows}
        />
      )}
      <TargetsTable releases={releases} rows={rows} />
    </>
  );
}
