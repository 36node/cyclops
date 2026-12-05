import type { AlertInstance } from "@repo/services/cyclops";
import { cn } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import Link from "next/link";

import { TABLE_FIRST, TABLE_ROW, TD, TH } from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { CARD, LocalTime, MONO_SM, SECTION_TITLE } from "@/features/clusters";

type CurrentAlertsProps = {
  /** 告警中和判定中的实例 */
  alerts: AlertInstance[];
  /** 没有 cluster 标签的实例属于管理集群；不知道管理集群是哪个时为 undefined */
  localClusterId?: string;
  /** 警报规则的总数；没查出来时为 null */
  ruleCount: number | null;
  error?: string;
};

function AlertObject({ alert }: { alert: AlertInstance }) {
  if (!alert.object) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className={MONO_SM}>
      {alert.namespace && (
        <span className="text-muted-foreground">{alert.namespace}/</span>
      )}
      {alert.object}
    </span>
  );
}

/** 总览页的「当前警报」：所有集群里告警中、判定中的实例 */
export function CurrentAlerts({
  alerts,
  localClusterId,
  ruleCount,
  error,
}: CurrentAlertsProps) {
  return (
    <section className={cn(CARD, "mt-6 overflow-hidden")}>
      <div className="flex items-center justify-between gap-3 p-4">
        <h2 className={SECTION_TITLE}>当前警报</h2>
        <Link
          className="text-[13px] underline hover:text-foreground"
          href="/monitoring/alerts"
        >
          {ruleCount === null
            ? "全部警报规则"
            : `全部警报规则（${ruleCount} 条）`}
        </Link>
      </div>
      <Table className="min-w-[720px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>规则</TableHead>
            <TableHead className={TH}>状态</TableHead>
            <TableHead className={TH}>集群</TableHead>
            <TableHead className={TH}>对象</TableHead>
            <TableHead className={TH}>开始时间</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {alerts.map((alert) => {
            const cluster = alert.cluster ?? localClusterId;
            return (
              <TableRow className={TABLE_ROW} key={alert.id}>
                <TableCell className={cn(TD, TABLE_FIRST)}>
                  {alert.name}
                </TableCell>
                <TableCell className={TD}>
                  <Tag tone={alert.status === "ALERTING" ? "bad" : "warn"}>
                    {alert.statusLabel}
                  </Tag>
                </TableCell>
                <TableCell className={TD}>
                  {cluster ? (
                    <Tag mono>{cluster}</Tag>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className={TD}>
                  <AlertObject alert={alert} />
                </TableCell>
                <TableCell className={TD}>
                  <LocalTime value={alert.occurredAt} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {alerts.length === 0 && (
        <div className="border-t px-4 py-8 text-center text-muted-foreground text-sm">
          {error ? `警报没查出来：${error}` : "现在没有告警中或判定中的警报。"}
        </div>
      )}
    </section>
  );
}
