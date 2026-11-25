import { listAppTokens, listEnvironments } from "@repo/services/deploy";
import type { Metadata } from "next";

import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { AccessPanel } from "./components/access-panel";

export const metadata: Metadata = {
  title: "运维管理系统 - 部署 - 环境",
};

export const dynamic = "force-dynamic";

export default async function EnvironmentsPage() {
  const [environments, appTokens] = await Promise.all([
    listEnvironments(),
    listAppTokens(),
  ]);

  return (
    <>
      <AutoRefresh intervalMs={10_000} />
      <PageHeader
        subTitle="每个环境一个 agent、一份凭证；agent 只能收发自己环境的指令"
        title="环境与接入"
      />
      <AccessPanel appTokens={appTokens} environments={environments} />
    </>
  );
}
