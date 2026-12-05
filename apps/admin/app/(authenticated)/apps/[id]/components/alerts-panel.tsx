"use client";

import { cn } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";

import {
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag, type TagTone } from "@/components/design/tag";
import { formatTime } from "@/features/apps";
import type { AppAlert, AppAlertsState } from "./use-app-data";

const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

const TONES: Record<AppAlert["status"], TagTone> = {
  ALERTING: "bad",
  PENDING: "warn",
  NORMAL: "neutral",
};

/** 从开始到现在过了多久：7 分钟、2 小时 5 分钟、3 天 4 小时 */
function formatDuration(since: string | null): string {
  if (!since) {
    return "—";
  }
  const minutes = Math.floor((Date.now() - Date.parse(since)) / MINUTE_MS);
  if (Number.isNaN(minutes) || minutes < 0) {
    return "—";
  }
  if (minutes < MINUTES_PER_HOUR) {
    return `${Math.max(minutes, 1)} 分钟`;
  }
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours < HOURS_PER_DAY) {
    const rest = minutes % MINUTES_PER_HOUR;
    return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
  }
  const days = Math.floor(hours / HOURS_PER_DAY);
  const rest = hours % HOURS_PER_DAY;
  return rest > 0 ? `${days} 天 ${rest} 小时` : `${days} 天`;
}

function Notice({ children }: { children: string }) {
  return (
    <div className="px-6 py-10 text-center text-muted-foreground text-sm">
      {children}
    </div>
  );
}

function AlertRow({ alert }: { alert: AppAlert }) {
  return (
    <TableRow className={TABLE_ROW}>
      <TableCell className={cn(TD, TABLE_FIRST, "whitespace-normal")}>
        <div>{alert.name}</div>
        {alert.content && (
          <div className="mt-0.5 max-w-md text-muted-foreground text-xs">
            {alert.content}
          </div>
        )}
      </TableCell>
      <TableCell className={TD}>
        <Tag tone={TONES[alert.status]}>{alert.statusLabel}</Tag>
      </TableCell>
      <TableCell className={cn(TD, "font-mono text-[13px]")}>
        {alert.object ?? "—"}
      </TableCell>
      <TableCell className={TD}>{formatTime(alert.occurredAt)}</TableCell>
      <TableCell className={TD}>{formatDuration(alert.occurredAt)}</TableCell>
    </TableRow>
  );
}

/** 警报由页面统一读一份（概览卡片也用），这里只管显示 */
export function AlertsPanel({ alerts, error }: AppAlertsState) {
  return (
    <div>
      <p className="text-[13px] text-muted-foreground">
        只显示和这个应用有关的警报。节点、存储这类集群级的警报由平台运维处理，不在这里显示。
      </p>
      <div className={cn(TABLE_FRAME, "mt-3")}>
        <Table className="min-w-[720px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(TH, TABLE_FIRST)}>规则</TableHead>
              <TableHead className={TH}>状态</TableHead>
              <TableHead className={TH}>对象</TableHead>
              <TableHead className={TH}>开始时间</TableHead>
              <TableHead className={TH}>持续</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(alerts ?? []).map((alert) => (
              <AlertRow alert={alert} key={alert.id} />
            ))}
          </TableBody>
        </Table>
        {error && <Notice>{`警报没查出来：${error}`}</Notice>}
        {!error && alerts?.length === 0 && (
          <Notice>现在没有和这个应用有关的警报。</Notice>
        )}
        {!(error || alerts) && <Notice>加载中…</Notice>}
      </div>
    </div>
  );
}
