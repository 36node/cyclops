import {
  getApp,
  listAppOperations,
  listChartVersions,
  listDeploymentTargets,
} from "@repo/services/deploy";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { requireViewer } from "@/lib/viewer";
import { AppDetailView } from "./components/app-detail";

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
  const [operations, targets, versions] = await Promise.all([
    listAppOperations(viewer, id),
    listDeploymentTargets({
      appId: app.key,
      environmentId: app.environmentId,
      profile: APP_PROFILE,
    }),
    listChartVersions(app.chartRef),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <AutoRefresh intervalMs={5000} />
      <AppDetailView
        app={app}
        operations={operations}
        target={targets[0] ?? null}
        versions={versions}
      />
    </div>
  );
}
