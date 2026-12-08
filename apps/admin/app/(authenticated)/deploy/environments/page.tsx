import { listAppTokens, listEnvironments } from "@repo/services/deploy";

import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";
import { AccessPanel } from "./components/access-panel";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 部署 - 集群",
});

export const dynamic = "force-dynamic";

export default async function EnvironmentsPage() {
  // layout 和 page 并行渲染：只在 layout 里拦，page 查到的数据仍会进响应
  await requireAdminPage();
  const [environments, appTokens] = await Promise.all([
    listEnvironments(),
    listAppTokens(),
  ]);

  return (
    <>
      <AutoRefresh intervalMs={10_000} />
      <PageHeader
        subTitle="每个集群一个 agent、一份凭证；agent 只能收发自己集群的指令"
        title="集群与接入"
      />
      <AccessPanel appTokens={appTokens} environments={environments} />
    </>
  );
}
