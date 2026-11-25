import {
  getRollbackVersion,
  listDeployments,
  listDeploymentTargets,
  listReleases,
  listTargetVariables,
} from "@repo/services/deploy";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { TargetDetail } from "./components/target-detail";

export const metadata: Metadata = {
  title: "运维管理系统 - 部署 - 应用详情",
};

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ appId: string; environmentId: string; profile: string }>;
};

export default async function DeployTargetPage({ params }: PageProps) {
  const ref = await params;
  const [targets, history, releases, rollbackVersion] = await Promise.all([
    listDeploymentTargets(ref),
    listDeployments(ref),
    listReleases(ref.appId),
    getRollbackVersion(ref),
  ]);
  const target = targets[0];
  if (!target) {
    notFound();
  }
  const variables = await listTargetVariables(ref);

  return (
    <>
      <AutoRefresh intervalMs={5000} />
      <PageHeader
        extra={
          <Link className="text-primary text-sm" href="/deploy/apps">
            返回列表
          </Link>
        }
        subTitle={`${ref.environmentId} / ${ref.profile}`}
        title={releases[0]?.name ?? ref.appId}
      />
      <TargetDetail
        history={history}
        latestVersion={releases[0]?.version ?? null}
        rollbackVersion={rollbackVersion}
        target={target}
        variables={variables}
      />
    </>
  );
}
