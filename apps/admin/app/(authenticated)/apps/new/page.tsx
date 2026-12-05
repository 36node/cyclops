import { listUsableNamespaces, newAppId } from "@repo/services/deploy";
import type { Metadata } from "next";

import { PAGE_TITLE } from "@/components/design/styles";
import { requireViewer } from "@/lib/viewer";
import { NewAppForm } from "./new-app-form";

export const metadata: Metadata = { title: "运维管理系统 - 新建应用" };

export const dynamic = "force-dynamic";

export default async function NewAppPage() {
  const namespaces = await listUsableNamespaces(await requireViewer());

  return (
    <div className="max-w-[720px]">
      <h1 className={PAGE_TITLE}>新建应用</h1>
      <p className="mt-1 text-muted-foreground text-sm">
        一个应用是一个 helm chart
        在一个集群里的一次部署。只有「基本信息」必填，其余两项不填也能创建。
      </p>
      <NewAppForm id={newAppId()} namespaces={namespaces} />
    </div>
  );
}
