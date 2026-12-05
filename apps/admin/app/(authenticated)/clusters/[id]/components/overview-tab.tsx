import {
  type ContainerSummary,
  getClusterOverview,
  getContainerSummary,
  listNodes,
  type MonitoringCluster,
  type Node,
} from "@repo/services/cyclops";
import type { AppSummary } from "@repo/services/deploy";
import { cn } from "@repo/ui";
import Link from "next/link";

import { TABLE_FIRST, TABLE_ROW, TD } from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { APP_STATUS, appStatusLabel } from "@/features/apps";
import {
  BTN_SM,
  bytesAmount,
  CARD,
  cpuAmount,
  NO_DATA,
  SECTION_TITLE,
  UsageBar,
  usagePercent,
} from "@/features/clusters";
import { firstError, settled, sumNodeDisks } from "@/features/clusters/data";
import { tabHref } from "../tabs";
import { DataNote } from "./data-note";

type Stat = { label: string; value: string; note: string };

/** 节点卡片：有就绪状态时说就绪了几个；经网关上报的集群没有就绪状态 */
function nodeStat(count: number, nodes: Node[] | null): Stat {
  const label = "节点";
  if (nodes === null || nodes.length === 0) {
    return { label, value: String(count), note: "就绪状态没有数据" };
  }
  const notReady = nodes.filter((node) => node.status === "NOT_READY").length;
  const unknown = nodes.filter((node) => node.status === "UNKNOWN").length;
  if (notReady > 0) {
    return { label, value: String(nodes.length), note: `${notReady} 个未就绪` };
  }
  if (unknown === nodes.length) {
    return { label, value: String(nodes.length), note: "就绪状态没有数据" };
  }
  return {
    label,
    value: String(nodes.length),
    note: unknown > 0 ? `${unknown} 个状态未知` : "全部就绪",
  };
}

function appStat(apps: AppSummary[]): Stat {
  const label = "应用";
  const value = String(apps.length);
  if (apps.length === 0) {
    return { label, value, note: "还没有应用" };
  }
  const problems = apps.filter((app) => APP_STATUS[app.status].problem).length;
  if (problems > 0) {
    return { label, value, note: `${problems} 个有问题` };
  }
  const running = apps.filter((app) => app.status === "running").length;
  return {
    label,
    value,
    note: running === apps.length ? "全部运行中" : `${running} 个运行中`,
  };
}

/** 容器卡片。经网关上报的集群没有 K8s 对象的状态，不把 0 当成真的 */
function containerStat(
  summary: ContainerSummary | null,
  gateway: boolean
): Stat {
  const label = "容器";
  if (summary === null) {
    return {
      label,
      value: NO_DATA,
      note: gateway ? "这个集群不上报容器状态" : "—",
    };
  }
  return {
    label,
    value: `${summary.running} 运行中`,
    note: `${summary.failed} 个失败`,
  };
}

function StatCard({ label, value, note }: Stat) {
  return (
    <div className={cn(CARD, "px-4 py-3.5")}>
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-1 font-semibold text-[22px] leading-[30px]">
        {value}
      </div>
      <div className="mt-0.5 text-muted-foreground text-xs">{note}</div>
    </div>
  );
}

function UsageCard({
  title,
  amount,
  percent,
}: {
  title: string;
  amount: string | null;
  percent: number | null;
}) {
  return (
    <div className={cn(CARD, "px-4 py-3.5")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-[13px]">{title}</span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {amount ?? NO_DATA}
        </span>
      </div>
      <div className="mt-1 mb-2 font-semibold text-xl">
        {percent === null ? "—" : `${percent}%`}
      </div>
      <UsageBar label={`${title}使用率`} percent={percent} />
    </div>
  );
}

function ClusterApps({
  apps,
  clusterId,
}: {
  apps: AppSummary[];
  clusterId: string;
}) {
  return (
    <section className={cn(CARD, "mt-4 overflow-hidden")}>
      <div className="flex items-center justify-between gap-3 p-4">
        <h2 className={SECTION_TITLE}>这个集群上的应用</h2>
        <Link
          className={cn(
            BTN_SM,
            "inline-flex items-center border bg-background font-medium hover:bg-accent"
          )}
          href={tabHref(clusterId, "apps")}
        >
          全部应用
        </Link>
      </div>
      <table className="w-full text-sm">
        <tbody>
          {apps.map((app) => (
            <tr className={cn("border-t", TABLE_ROW)} key={app.id}>
              <td className={cn(TD, TABLE_FIRST)}>
                <Link
                  className="font-semibold hover:underline"
                  href={`/apps/${app.id}`}
                >
                  {app.name}
                </Link>
              </td>
              <td className={TD}>
                {app.chartName} {app.chartVersion ?? "—"}
              </td>
              <td className={TD}>
                <Tag tone={APP_STATUS[app.status].tone}>
                  {appStatusLabel(app)}
                </Tag>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {apps.length === 0 && (
        <div className="border-t px-6 py-10 text-center text-muted-foreground text-sm">
          这个集群上还没有在界面里创建的应用。
        </div>
      )}
    </section>
  );
}

type OverviewTabProps = {
  scope: MonitoringCluster;
  /** 经网关上报指标的集群：没有 K8s 对象的状态 */
  gateway: boolean;
  apps: AppSummary[];
};

/** 「概览」tab：四个数字、三张用量卡、这个集群上的应用 */
export async function OverviewTab({ scope, gateway, apps }: OverviewTabProps) {
  const results = await Promise.allSettled([
    getClusterOverview(scope),
    listNodes(scope),
    // 容器状态来自 kube-state-metrics，只有管理集群有
    scope.local ? getContainerSummary(scope) : Promise.resolve(null),
  ] as const);
  const [overviewResult, nodesResult, containersResult] = results;
  const overview = settled(overviewResult, null);
  const nodes = settled(nodesResult, null);
  const disks = nodes ? sumNodeDisks(nodes) : null;
  const alerts = overview?.alerts ?? { alerting: 0, pending: 0 };
  const cpu = overview?.cpu ?? { usage: 0, capacity: 0 };
  const memory = overview?.memory ?? { usage: 0, capacity: 0 };

  return (
    <div>
      <DataNote error={firstError(results) ?? overview?.error} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <StatCard {...nodeStat(overview?.nodes ?? 0, nodes)} />
        <StatCard
          label="警报"
          note={`${alerts.pending} 条判定中`}
          value={`${alerts.alerting} 条告警中`}
        />
        <StatCard {...appStat(apps)} />
        <StatCard
          {...containerStat(settled(containersResult, null), gateway)}
        />
      </div>
      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3">
        <UsageCard
          amount={cpuAmount(cpu.usage, cpu.capacity)}
          percent={usagePercent(cpu.usage, cpu.capacity)}
          title="CPU"
        />
        <UsageCard
          amount={bytesAmount(memory.usage, memory.capacity)}
          percent={usagePercent(memory.usage, memory.capacity)}
          title="内存"
        />
        <UsageCard
          amount={
            disks ? bytesAmount(disks.usedBytes, disks.capacityBytes) : null
          }
          percent={
            disks ? usagePercent(disks.usedBytes, disks.capacityBytes) : null
          }
          title="磁盘"
        />
      </div>
      <ClusterApps apps={apps} clusterId={scope.id} />
    </div>
  );
}
