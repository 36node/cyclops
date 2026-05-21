import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import {
  type ApplicationDeployTaskSummary,
  getApplicationDetail,
} from "@/features/application";
import { ApplicationEmptyState } from "./components/application-empty-state";
import { ApplicationServiceList } from "./components/application-service-list";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ApplicationPageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

function isActiveDeployTask(task?: ApplicationDeployTaskSummary) {
  return task?.status === "PENDING" || task?.status === "RUNNING";
}

export default async function ApplicationPage({
  params,
}: ApplicationPageProps) {
  const { appId: site } = await params;
  const application = await getApplicationDetail(site);

  if (!application) {
    notFound();
  }

  const isDeploying = isActiveDeployTask(application.deployTask);

  // 即使首次部署 namespace 尚未创建，只要 deploy 任务已进入 PENDING/RUNNING
  // 就直接进入服务列表页，使用"部署中"占位 UI；任务终态后下一次刷新会按真实
  // 部署态回到原状。
  if (!(application.isDeployed || isDeploying)) {
    return (
      <>
        <AutoRefresh intervalMs={env.APPLICATION_REFRESH_MS} />
        <ApplicationEmptyState application={application} />
      </>
    );
  }

  return (
    <>
      <AutoRefresh intervalMs={env.APPLICATION_REFRESH_MS} />
      <ApplicationServiceList
        application={application}
        isDeploying={isDeploying}
      />
    </>
  );
}
