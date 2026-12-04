import { getClusterOverview } from "@repo/services/cyclops";
import { listClusterApps, listEnvironments } from "@repo/services/deploy";
import { Badge } from "@repo/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { requireViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "运维管理系统 - 集群监控" };

export const dynamic = "force-dynamic";

const GIB = 1024 ** 3;

function usage(used: number, capacity: number, unit: string, scale = 1) {
  if (!(capacity > 0)) {
    return "没有数据";
  }
  const percent = Math.round((used / capacity) * 100);
  return `${(used / scale).toFixed(1)} / ${(capacity / scale).toFixed(0)} ${unit}（${percent}%）`;
}

export default async function ClustersPage() {
  const viewer = await requireViewer();
  if (!viewer.isOps) {
    notFound();
  }
  const [environments, view] = await Promise.all([
    listEnvironments(),
    loadMonitoringView(),
  ]);
  const active = environments.filter((item) => !item.revoked);
  const scopes =
    view.mode === "single"
      ? active.map((item) => ({
          id: item.id,
          local: false,
          online: item.online,
        }))
      : view.clusters;
  const rows = await Promise.all(
    scopes.map(async (cluster) => ({
      overview: await getClusterOverview(cluster),
      apps: (await listClusterApps(viewer, cluster.id)).length,
      registered: active.some((item) => item.id === cluster.id),
    }))
  );

  return (
    <div className="mx-auto max-w-6xl">
      <AutoRefresh intervalMs={30_000} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-semibold text-xl leading-8">集群监控</h1>
          <p className="mt-1 text-muted-foreground text-sm">
            {rows.length} 个集群。点进去看节点、存储、警报、应用和命名空间。
          </p>
        </div>
        <Link
          className="inline-flex h-9 items-center rounded-md border px-4 font-medium text-sm hover:bg-accent"
          href="/deploy/environments"
        >
          接入集群
        </Link>
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {rows.map(({ overview, apps, registered }) => (
          <Link
            className="block rounded-lg border p-5 transition-colors hover:border-foreground/30"
            href={
              registered
                ? `/clusters/${overview.cluster.id}`
                : `/monitoring/glance?env=${overview.cluster.id}`
            }
            key={overview.cluster.id}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold">
                {overview.cluster.id}
              </span>
              {overview.cluster.local && (
                <Badge variant="outline">管理集群</Badge>
              )}
              {overview.cluster.online !== null && (
                <Badge
                  variant={
                    overview.cluster.online ? "secondary" : "destructive"
                  }
                >
                  {overview.cluster.online ? "agent 在线" : "agent 离线"}
                </Badge>
              )}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">节点</dt>
              <dd>{overview.nodes} 个</dd>
              <dt className="text-muted-foreground">CPU</dt>
              <dd>{usage(overview.cpu.usage, overview.cpu.capacity, "核")}</dd>
              <dt className="text-muted-foreground">内存</dt>
              <dd>
                {usage(
                  overview.memory.usage,
                  overview.memory.capacity,
                  "GiB",
                  GIB
                )}
              </dd>
              <dt className="text-muted-foreground">警报</dt>
              <dd
                className={
                  overview.alerts.alerting > 0 ? "text-destructive" : ""
                }
              >
                {overview.alerts.alerting} 条告警中，{overview.alerts.pending}{" "}
                条判定中
              </dd>
              <dt className="text-muted-foreground">应用</dt>
              <dd>{apps} 个</dd>
            </dl>
            {overview.error && (
              <p className="mt-3 text-muted-foreground text-xs">
                部分数据没查出来：{overview.error}
              </p>
            )}
          </Link>
        ))}
      </div>
      {rows.length === 0 && (
        <div className="mt-5 rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
          还没有接入集群。
        </div>
      )}
    </div>
  );
}
