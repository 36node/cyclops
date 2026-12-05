import {
  type AlertInstance,
  type AlertRule,
  type AlertRuleStatus,
  listAlertInstances,
  listAlertRules,
  type MonitoringCluster,
} from "@repo/services/cyclops";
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

import {
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag, type TagTone } from "@/components/design/tag";
import { BTN_SM, elapsedSince, LocalTime, MONO_SM } from "@/features/clusters";
import { firstError, settled } from "@/features/clusters/data";
import { tabHref } from "../tabs";
import { DataNote } from "./data-note";

const STATUS_TONE: Record<AlertRuleStatus, TagTone> = {
  ALERTING: "bad",
  PENDING: "warn",
  NORMAL: "ok",
};

const FILTERS: [AlertRuleStatus | null, string][] = [
  [null, "全部"],
  ["ALERTING", "告警中"],
  ["PENDING", "判定中"],
  ["NORMAL", "正常"],
];

/** URL 里的 status 参数：只认三种状态，别的当作「全部」 */
export function parseAlertStatus(
  value: string | string[] | undefined
): AlertRuleStatus | null {
  const first = Array.isArray(value) ? value[0] : value;
  return FILTERS.find(([status]) => status === first)?.[0] ?? null;
}

/** 一条规则针对的对象：它的告警实例的对象，多个时写第一个和总数 */
function ruleObject(
  rule: AlertRule,
  instances: AlertInstance[]
): string | null {
  const objects = [
    ...new Set(
      instances
        .filter((item) => item.name === rule.name && item.object)
        .map((item) => item.object)
    ),
  ];
  if (objects.length === 0) {
    return null;
  }
  return objects.length === 1
    ? objects[0]
    : `${objects[0]} 等 ${objects.length} 个`;
}

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

function RuleRow({
  rule,
  instances,
}: {
  rule: AlertRule;
  instances: AlertInstance[];
}) {
  const active = rule.status !== "NORMAL";
  const object = active ? ruleObject(rule, instances) : null;
  return (
    <TableRow className={TABLE_ROW}>
      <TableCell className={cn(TD, TABLE_FIRST)}>{rule.name}</TableCell>
      <TableCell className={TD}>
        <Tag tone={STATUS_TONE[rule.status]}>{rule.statusLabel}</Tag>
      </TableCell>
      <TableCell className={cn(TD, MONO_SM)}>{object ?? <Dash />}</TableCell>
      <TableCell className={TD}>
        {active && rule.occurredAt ? (
          <LocalTime value={rule.occurredAt} />
        ) : (
          <Dash />
        )}
      </TableCell>
      <TableCell className={TD}>
        {active && rule.occurredAt ? elapsedSince(rule.occurredAt) : <Dash />}
      </TableCell>
    </TableRow>
  );
}

function FilterChips({
  clusterId,
  rules,
  current,
}: {
  clusterId: string;
  rules: AlertRule[];
  current: AlertRuleStatus | null;
}) {
  const base = tabHref(clusterId, "alerts");
  return (
    <div className="flex flex-wrap gap-1.5">
      {FILTERS.map(([status, label]) => {
        const count = status
          ? rules.filter((rule) => rule.status === status).length
          : rules.length;
        return (
          <Link
            aria-current={status === current ? "true" : undefined}
            className={cn(
              BTN_SM,
              "inline-flex items-center border font-medium hover:bg-accent",
              status === current
                ? "bg-neutral-200 dark:bg-neutral-800"
                : "bg-background"
            )}
            href={status ? `${base}&status=${status}` : base}
            key={label}
          >
            {label} {count}
          </Link>
        );
      })}
    </div>
  );
}

type AlertsTabProps = {
  scope: MonitoringCluster;
  status: AlertRuleStatus | null;
};

/** 「警报」tab：全部警报规则在这个集群里的状态 */
export async function AlertsTab({ scope, status }: AlertsTabProps) {
  const results = await Promise.allSettled([
    listAlertRules(scope),
    listAlertInstances(scope),
  ] as const);
  const [rulesResult, instancesResult] = results;
  const rules = settled(rulesResult, []);
  const instances = settled(instancesResult, []);
  const shown = status ? rules.filter((rule) => rule.status === status) : rules;

  return (
    <div>
      <DataNote error={firstError(results)} />
      <FilterChips clusterId={scope.id} current={status} rules={rules} />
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
            {shown.map((rule, index) => (
              // 同一组里可以有同名规则（阈值不同），rule.id 不唯一
              <RuleRow
                instances={instances}
                key={`${rule.id}:${index}`}
                rule={rule}
              />
            ))}
          </TableBody>
        </Table>
        {shown.length === 0 && (
          <div className="border-t px-6 py-10 text-center text-muted-foreground text-sm">
            没有这种状态的警报规则。
          </div>
        )}
      </div>
      <div className="mt-2 text-muted-foreground text-xs">
        某个应用自己的警报也会出现在那个应用的「警报」里。
      </div>
    </div>
  );
}
