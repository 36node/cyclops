import {
  getApp,
  listAppOperations,
  listDeploymentTargets,
} from "@repo/services/deploy";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { PAGE_WIDE } from "@/components/design/styles";
import { requireViewer } from "@/lib/viewer";
import { AppDetailView } from "./components/app-detail";
import { ExternalAppDetail } from "./components/external-app-detail";

export const metadata: Metadata = { title: "运维管理系统 - 应用" };

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

const APP_PROFILE = "default";

export default async function AppPage({ params }: PageProps) {
  const { id } = await params;
  const viewer = await requireViewer();
  const app = await getApp(viewer, id).catch(() => null);
  if (!app) {
    notFound();
  }
  if (app.externallyManaged) {
    return (
      <div className={PAGE_WIDE}>
        <AutoRefresh intervalMs={5000} />
        <ExternalAppDetail app={app} />
      </div>
    );
  }
  const [operations, targets] = await Promise.all([
    listAppOperations(viewer, id),
    listDeploymentTargets({
      appId: app.key,
      environmentId: app.environmentId,
      profile: APP_PROFILE,
    }),
  ]);

  return (
    <div className={PAGE_WIDE}>
      <AutoRefresh intervalMs={5000} />
      <AppDetailView
        app={app}
        operations={operations}
        target={targets[0] ?? null}
      />
    </div>
  );
}
