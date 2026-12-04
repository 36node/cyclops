import { getClusterOverview } from "@repo/services/cyclops";
import {
  listClusterApps,
  listClusterNamespaces,
  listEnvironments,
} from "@repo/services/deploy";
import { Badge } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { APP_STATUS } from "@/features/apps";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { requireViewer } from "@/lib/viewer";
import { NamespacesPanel } from "./namespaces-panel";

export const metadata: Metadata = { title: "运维管理系统 - 集群" };

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

const GIB = 1024 ** 3;

export default async function ClusterPage({ params }: PageProps) {
  const { id } = await params;
  const viewer = await requireViewer();
  const environment = viewer.isOps
    ? (await listEnvironments()).find((item) => item.id === id)
    : undefined;
  if (!environment) {
    notFound();
  }
  const view = await loadMonitoringView(id);
  const scope =
    view.mode === "cluster"
      ? view.cluster
      : { id, local: false, online: environment.online };
  const [overview, apps, namespaces] = await Promise.all([
    getClusterOverview(scope),
    listClusterApps(viewer, id),
    listClusterNamespaces(viewer, id),
  ]);
  const monitoring = [
    ["概览", "/monitoring/glance"],
    ["节点", "/monitoring/nodes"],
    ["存储", "/monitoring/storages"],
    ["警报", "/monitoring/alerts"],
  ] as const;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <AutoRefresh intervalMs={15_000} />
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono font-semibold text-xl leading-8">{id}</h1>
          <Badge variant={environment.online ? "secondary" : "destructive"}>
            {environment.online ? "agent 在线" : "agent 离线"}
          </Badge>
        </div>
        <p className="mt-1 text-muted-foreground text-sm">
          agent 版本 {environment.agentVersion ?? "—"} · 最近上报{" "}
          {environment.lastSeenAt
            ? new Date(environment.lastSeenAt).toLocaleString("zh-CN")
            : "—"}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["节点", `${overview.nodes} 个`],
          [
            "CPU",
            overview.cpu.capacity > 0
              ? `${overview.cpu.usage.toFixed(1)} / ${overview.cpu.capacity.toFixed(0)} 核`
              : "没有数据",
          ],
          [
            "内存",
            overview.memory.capacity > 0
              ? `${(overview.memory.usage / GIB).toFixed(1)} / ${(overview.memory.capacity / GIB).toFixed(0)} GiB`
              : "没有数据",
          ],
          [
            "警报",
            `${overview.alerts.alerting} 告警中 · ${overview.alerts.pending} 判定中`,
          ],
        ].map(([label, value]) => (
          <div className="rounded-lg border p-4" key={label}>
            <div className="text-muted-foreground text-sm">{label}</div>
            <div className="mt-1 font-semibold text-lg">{value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">这个集群的监控：</span>
        {monitoring.map(([label, href]) => (
          <Link
            className="rounded-md border px-3 py-1.5 hover:bg-accent"
            href={`${href}?env=${id}`}
            key={href}
          >
            {label}
          </Link>
        ))}
        <Link
          className="rounded-md border px-3 py-1.5 hover:bg-accent"
          href="/deploy/environments"
        >
          接入与凭证
        </Link>
      </div>

      <section className="rounded-lg border">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b p-5">
          <div>
            <h2 className="font-semibold">应用</h2>
            <p className="mt-1 text-muted-foreground text-sm">
              这个集群上全部命名空间里的应用。
            </p>
          </div>
          <Link
            className="text-muted-foreground text-sm underline"
            href={`/deploy/apps?env=${id}`}
          >
            用 .cyclops/ 发布的应用（旧）
          </Link>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>应用</TableHead>
              <TableHead>命名空间</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>Chart 与版本</TableHead>
              <TableHead>创建人</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {apps.map((app) => (
              <TableRow key={app.id}>
                <TableCell>
                  <Link
                    className="font-semibold hover:underline"
                    href={`/apps/${app.id}`}
                  >
                    {app.name}
                  </Link>
                  <div className="font-mono text-muted-foreground text-xs">
                    {app.id}
                  </div>
                </TableCell>
                <TableCell className="font-mono text-sm">
                  {app.namespace}
                </TableCell>
                <TableCell>
                  <Badge variant={APP_STATUS[app.status].variant}>
                    {APP_STATUS[app.status].label}
                  </Badge>
                </TableCell>
                <TableCell>
                  {app.chartName}{" "}
                  <span className="font-mono text-sm">
                    {app.chartVersion ?? "—"}
                  </span>
                </TableCell>
                <TableCell className="text-sm">{app.createdBy}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {apps.length === 0 && (
          <div className="px-6 py-10 text-center text-muted-foreground text-sm">
            这个集群上还没有在界面里创建的应用。
          </div>
        )}
      </section>

      <NamespacesPanel environmentId={id} namespaces={namespaces} />
    </div>
  );
}
