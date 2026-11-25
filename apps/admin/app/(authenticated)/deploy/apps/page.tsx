import {
  type DeploymentSummary,
  type EnvironmentSummary,
  listDeploymentTargets,
  listEnvironments,
  listReleases,
  queryTargetStatus,
  type Snapshot,
} from "@repo/services/deploy";
import type { Metadata } from "next";

import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { DeployDialog } from "./components/deploy-dialog";
import { TargetsTable } from "./components/targets-table";

export const metadata: Metadata = {
  title: "运维管理系统 - 部署 - 应用",
};

export const dynamic = "force-dynamic";

export type TargetRow = DeploymentSummary & {
  /** 向 agent 实时查询到的工作负载；环境离线或查询失败时为 null */
  live: Snapshot | null;
};

/** 已部署的目标向 agent 查一次实时状态；部署时的快照是 helm / compose 刚返回时的，通常还没就绪 */
async function withLiveStatus(
  targets: DeploymentSummary[],
  environments: EnvironmentSummary[]
): Promise<TargetRow[]> {
  const online = new Set(
    environments.filter((env) => env.online).map((env) => env.id)
  );
  return await Promise.all(
    targets.map(async (target) => {
      const deployed =
        target.action === "deploy" && target.status === "succeeded";
      if (!(deployed && online.has(target.environmentId))) {
        return { ...target, live: null };
      }
      try {
        return {
          ...target,
          live: await queryTargetStatus(target.environmentId, target.target),
        };
      } catch {
        return { ...target, live: null };
      }
    })
  );
}

type PageProps = { searchParams: Promise<{ env?: string }> };

export default async function DeployAppsPage({ searchParams }: PageProps) {
  const { env } = await searchParams;
  const [environments, releases, targets] = await Promise.all([
    listEnvironments(),
    listReleases(),
    listDeploymentTargets(env ? { environmentId: env } : {}),
  ]);
  const rows = await withLiveStatus(targets, environments);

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
        subTitle={env ? `环境 ${env}` : "全部环境"}
        title="应用部署"
      />
      <TargetsTable releases={releases} rows={rows} />
    </>
  );
}
