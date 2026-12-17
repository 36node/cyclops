import { getUserSafe } from "@repo/services/auth";
import { resolveMonitoringView } from "@repo/services/cyclops";
import { listEnvironments } from "@repo/services/deploy";
import { SidebarInset } from "@repo/ui";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { Header } from "@/components/header";
import { ResizableSidebarProvider } from "@/components/resizable-sidebar";
import { AppSidebar } from "@/components/sidebar";
import { env } from "@/env";
import { ClusterCredentialProvider } from "@/features/clusters";
import { loadViewer } from "@/lib/viewer";
import { loadSession } from "@/stargate";
import { getRoutes } from "./routes";

type AppLayoutProperties = {
  readonly children: ReactNode;
  readonly detail: ReactNode;
};

const AppLayout = async ({ children, detail }: AppLayoutProperties) => {
  const session = await loadSession();
  if (!session) {
    redirect("/sign-in");
  }
  const userId = session.subject;
  const user = await getUserSafe(userId);
  if (!user) {
    redirect("/sign-in");
  }
  const viewer = await loadViewer();
  if (!viewer) {
    redirect("/sign-in");
  }
  const routes = await getRoutes(viewer);
  // 集群切换器只出现在管理员的页面上；普通账号不下发集群列表
  const environments =
    viewer.isAdmin && env.CYCLOPS_DEPLOY_ENABLED === "true"
      ? (await listEnvironments()).map(({ id, online }) => ({ id, online }))
      : [];
  const monitoringView = resolveMonitoringView(environments);
  const monitoringClusters =
    // 只有一个集群时没有可切换的
    monitoringView.mode === "single" || monitoringView.clusters.length < 2
      ? []
      : monitoringView.clusters.map(({ id, online }) => ({ id, online }));

  const content = (
    <ResizableSidebarProvider>
      {/* 侧栏和 Provider 一起水合，避免手机上先切到抽屉模式再接管桌面 HTML。 */}
      <AppSidebar isAdmin={viewer.isAdmin} routes={routes} user={user} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <Suspense>
          <Header
            environments={environments}
            isAdmin={viewer.isAdmin}
            monitoringClusters={monitoringClusters}
            routes={routes}
          />
        </Suspense>
        <div className="relative flex-1 overflow-hidden">
          <main className="scrollbar-custom h-full overflow-y-auto px-8 py-7">
            <Suspense>{children}</Suspense>
          </main>
          <Suspense>{detail}</Suspense>
        </div>
      </SidebarInset>
    </ResizableSidebarProvider>
  );
  return viewer.isAdmin ? (
    <ClusterCredentialProvider>{content}</ClusterCredentialProvider>
  ) : (
    content
  );
};

export default AppLayout;
