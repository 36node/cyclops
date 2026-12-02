import type { ClusterOverview } from "@repo/services/cyclops";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import Link from "next/link";

import { formatBytes } from "../storages/format";

function percent(usage: number, capacity: number) {
  if (!(capacity > 0)) {
    return 0;
  }
  return Math.min(100, Math.max(0, (usage / capacity) * 100));
}

function UsageRow({
  label,
  usage,
  capacity,
  text,
}: {
  label: string;
  usage: number;
  capacity: number;
  text: string;
}) {
  const value = percent(usage, capacity);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">
          {capacity > 0 ? `${text}（${value.toFixed(0)}%）` : "没有数据"}
        </span>
      </div>
      <div
        aria-label={`${label}使用率`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={Math.round(value)}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
      >
        <div
          className="h-full rounded-full bg-[var(--chart-2)]"
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}

function OnlineBadge({ online }: { online: boolean | null }) {
  // 没有登记 agent 的管理集群：没有在线状态可言
  if (online === null) {
    return null;
  }
  return online ? (
    <Badge variant="secondary">agent 在线</Badge>
  ) : (
    <Badge variant="destructive">agent 离线</Badge>
  );
}

/** 总览页上一个集群的卡片，点进去看这个集群 */
export function ClusterOverviewCard({
  overview,
}: {
  overview: ClusterOverview;
}) {
  const { cluster, nodes, cpu, memory, alerts } = overview;
  return (
    <Link
      aria-label={`查看集群 ${cluster.id}`}
      className="block rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
      href={`/monitoring/glance?env=${encodeURIComponent(cluster.id)}`}
    >
      <Card className="h-full transition-colors hover:border-foreground/30">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{cluster.id}</span>
            {cluster.local && <Badge variant="outline">管理集群</Badge>}
            <OnlineBadge online={cluster.online} />
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="font-semibold text-2xl tabular-nums">{nodes}</div>
              <div className="text-muted-foreground text-xs">节点</div>
            </div>
            <div>
              <div
                className={`font-semibold text-2xl tabular-nums ${alerts.alerting > 0 ? "text-destructive" : ""}`}
              >
                {alerts.alerting}
              </div>
              <div className="text-muted-foreground text-xs">告警中</div>
            </div>
            <div>
              <div className="font-semibold text-2xl tabular-nums">
                {alerts.pending}
              </div>
              <div className="text-muted-foreground text-xs">判定中</div>
            </div>
          </div>
          <UsageRow
            capacity={cpu.capacity}
            label="CPU"
            text={`${cpu.usage.toFixed(1)} / ${cpu.capacity.toFixed(0)} 核`}
            usage={cpu.usage}
          />
          <UsageRow
            capacity={memory.capacity}
            label="内存"
            text={`${formatBytes(memory.usage)} / ${formatBytes(memory.capacity)}`}
            usage={memory.usage}
          />
          {overview.error && (
            <p className="text-destructive text-xs">
              部分数据加载失败：{overview.error}
            </p>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
