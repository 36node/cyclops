import type { ClusterOverview } from "@repo/services/cyclops";
import type { EnvironmentSummary } from "@repo/services/deploy";
import { cn } from "@repo/ui";
import Link from "next/link";

import { Tag } from "@/components/design/tag";
import {
  bytesAmount,
  CARD,
  cpuAmount,
  relativeTime,
  UsageBar,
  usagePercent,
  withPercent,
} from "@/features/clusters";
import type { DiskTotals } from "@/features/clusters/data";

export type ClusterCardData = {
  overview: ClusterOverview;
  /** 这个集群上的应用数 */
  apps: number;
  /** 登记的信息；没有登记 agent 的管理集群没有 */
  environment?: EnvironmentSummary;
  storage: DiskTotals | null;
};

function AgentTag({ online }: { online: boolean | null }) {
  // 没有登记 agent 的管理集群：没有在线状态可言
  if (online === null) {
    return null;
  }
  return online ? (
    <Tag tone="ok">agent 在线</Tag>
  ) : (
    <Tag tone="bad">agent 离线</Tag>
  );
}

function Figure({
  label,
  value,
  alert = false,
}: {
  label: string;
  value: number;
  alert?: boolean;
}) {
  return (
    <div>
      <div
        className={cn(
          "font-semibold text-[22px] tabular-nums",
          alert && "text-red-700 dark:text-red-400"
        )}
      >
        {value}
      </div>
      <div className="text-muted-foreground text-xs">{label}</div>
    </div>
  );
}

function UsageRow({
  label,
  amount,
  percent,
  className,
}: {
  label: string;
  amount: string | null;
  percent: number | null;
  className: string;
}) {
  return (
    <div className={className}>
      <div className="flex justify-between gap-2 text-[13px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">{withPercent(amount, percent)}</span>
      </div>
      <UsageBar className="mt-1.5" label={`${label}使用率`} percent={percent} />
    </div>
  );
}

/** 总览页上一个集群的卡片，点进去看这个集群 */
export function ClusterCard({
  overview,
  apps,
  environment,
  storage,
}: ClusterCardData) {
  const { cluster, cpu, memory, alerts } = overview;
  return (
    <Link
      className={cn(
        CARD,
        "block px-5 py-[18px] transition-colors hover:border-neutral-400 dark:hover:border-neutral-600"
      )}
      href={
        environment
          ? `/clusters/${cluster.id}`
          : `/monitoring/glance?env=${encodeURIComponent(cluster.id)}`
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono font-semibold text-base">
            {cluster.id}
          </span>
          {cluster.local && <Tag>管理集群</Tag>}
        </span>
        <AgentTag online={cluster.online} />
      </div>
      <div className="mt-1 text-muted-foreground text-xs">
        {environment
          ? `agent ${environment.agentVersion ?? "—"} · 心跳 ${relativeTime(environment.lastSeenAt)}`
          : "没有登记 agent"}
      </div>
      <div className="mt-4 grid grid-cols-4 gap-2">
        <Figure label="节点" value={overview.nodes} />
        <Figure label="应用" value={apps} />
        <Figure
          alert={alerts.alerting > 0}
          label="告警中"
          value={alerts.alerting}
        />
        <Figure label="判定中" value={alerts.pending} />
      </div>
      <UsageRow
        amount={cpuAmount(cpu.usage, cpu.capacity)}
        className="mt-4"
        label="CPU"
        percent={usagePercent(cpu.usage, cpu.capacity)}
      />
      <UsageRow
        amount={bytesAmount(memory.usage, memory.capacity)}
        className="mt-3"
        label="内存"
        percent={usagePercent(memory.usage, memory.capacity)}
      />
      <UsageRow
        amount={
          storage ? bytesAmount(storage.usedBytes, storage.capacityBytes) : null
        }
        className="mt-3"
        label="存储"
        percent={
          storage
            ? usagePercent(storage.usedBytes, storage.capacityBytes)
            : null
        }
      />
      {overview.error && (
        <p className="mt-3 text-muted-foreground text-xs">
          部分数据没查出来：{overview.error}
        </p>
      )}
    </Link>
  );
}
