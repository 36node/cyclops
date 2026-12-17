import { listEnvironments } from "@repo/services/deploy";
import { redirect } from "next/navigation";

import { PAGE_TITLE, PAGE_WIDE } from "@/components/design/styles";
import { RegisterClusterButton } from "@/features/clusters";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";
import { tabHref } from "./[id]/tabs";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 集群监控",
});

export const dynamic = "force-dynamic";

/** 兼容书签和删除集群后的返回地址，优先进入第一个未吊销的集群。 */
export default async function ClustersPage() {
  await requireAdminPage();
  const environments = await listEnvironments();
  const first = environments.find((item) => !item.revoked) ?? environments[0];
  if (first) {
    redirect(tabHref(first.id, first.revoked ? "access" : "overview"));
  }
  return (
    <div className={PAGE_WIDE}>
      <h1 className={PAGE_TITLE}>集群监控</h1>
      <div className="mt-5 rounded-[10px] border border-dashed px-6 py-12 text-center">
        <p className="mb-4 text-muted-foreground text-sm">还没有接入集群。</p>
        <RegisterClusterButton />
      </div>
    </div>
  );
}
