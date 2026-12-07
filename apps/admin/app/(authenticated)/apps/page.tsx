import { listApps } from "@repo/services/deploy";
import { Button } from "@repo/ui";
import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AutoRefresh } from "@/components/auto-refresh";
import { PAGE_TITLE, PAGE_WIDE } from "@/components/design/styles";
import { APP_STATUS } from "@/features/apps";
import { requireViewer } from "@/lib/viewer";
import { AppsTable } from "./components/apps-table";

export const metadata: Metadata = { title: "运维管理系统 - 应用管理" };

export const dynamic = "force-dynamic";

export default async function AppsPage() {
  const apps = await listApps(await requireViewer());
  const clusters = [...new Set(apps.map((app) => app.environmentId))].sort();
  const problems = apps.filter((app) => APP_STATUS[app.status].problem).length;

  return (
    <div className={PAGE_WIDE}>
      <AutoRefresh intervalMs={5000} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={PAGE_TITLE}>应用管理</h1>
          <p className="mt-1 text-muted-foreground text-sm">
            {apps.length === 0
              ? "还没有应用"
              : `${apps.length} 个应用，分布在 ${clusters.length} 个集群${problems > 0 ? `，${problems} 个有问题` : ""}`}
          </p>
        </div>
        <Button asChild className="rounded-lg px-3.5 has-[>svg]:px-3.5">
          <Link href="/apps/new">
            <PlusIcon className="size-[15px]" strokeWidth={2.2} />
            新建应用
          </Link>
        </Button>
      </div>
      <AppsTable apps={apps} clusters={clusters} />
      <p className="mt-3 text-[13px] text-muted-foreground">
        这里列出你能用的命名空间里的全部应用。同一个命名空间里应用名称不重复。
      </p>
    </div>
  );
}
