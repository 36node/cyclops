import { promFetch } from "./client";
import type {
  AlertRule,
  AlertRuleStatus,
  PrometheusRule,
  PrometheusRuleAlert,
  PrometheusRuleGroup,
  PrometheusRuleState,
  PrometheusRulesResponse,
} from "./types";

const PROMETHEUS_RULES_PATH = "/api/v1/rules";

const alertRuleStateMap: Record<
  PrometheusRuleState,
  { status: AlertRuleStatus; statusLabel: string }
> = {
  firing: { status: "ALERTING", statusLabel: "告警中" },
  pending: { status: "PENDING", statusLabel: "判定中" },
  inactive: { status: "NORMAL", statusLabel: "正常" },
} as const;

function toStatus(state?: PrometheusRuleState) {
  return state ? alertRuleStateMap[state] : alertRuleStateMap.inactive;
}

function getEarliestActiveAt(alerts?: PrometheusRuleAlert[]): string | null {
  if (!alerts?.length) {
    return null;
  }

  const timestamps = alerts
    .map((alert) => alert.activeAt)
    .filter((value): value is string => !!value)
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value));

  if (timestamps.length === 0) {
    return null;
  }

  return new Date(Math.min(...timestamps)).toISOString();
}

function toAlertRule(
  rule: PrometheusRule,
  group: PrometheusRuleGroup
): AlertRule {
  const { status, statusLabel } = toStatus(rule.state);
  const occurredAt = getEarliestActiveAt(rule.alerts);

  return {
    id: `${group.name}:${rule.name}`,
    name: rule.name,
    status,
    statusLabel,
    content: rule.annotations?.summary,
    occurredAt,
    severity: rule.labels?.severity,
  };
}

const STATUS_PRIORITY: Record<AlertRuleStatus, number> = {
  ALERTING: 0,
  PENDING: 1,
  NORMAL: 2,
};

function sortAlertRules(left: AlertRule, right: AlertRule): number {
  const statusDiff =
    STATUS_PRIORITY[left.status] - STATUS_PRIORITY[right.status];
  if (statusDiff !== 0) {
    return statusDiff;
  }

  const leftTime = left.occurredAt ? new Date(left.occurredAt).getTime() : 0;
  const rightTime = right.occurredAt ? new Date(right.occurredAt).getTime() : 0;
  if (rightTime !== leftTime) {
    return rightTime - leftTime;
  }

  return left.name.localeCompare(right.name);
}

export async function listAlertRules(): Promise<AlertRule[]> {
  const response = await promFetch<PrometheusRulesResponse>(
    PROMETHEUS_RULES_PATH
  );

  if (response.status !== "success") {
    throw new Error(response.error || "Prometheus rules query failed");
  }

  const rules =
    response.data?.groups?.flatMap((group) =>
      (group.rules ?? [])
        .filter((rule) => rule.type === "alerting")
        .filter((rule) => rule.labels?.severity !== "none")
        .map((rule) => toAlertRule(rule, group))
    ) ?? [];

  return rules.sort(sortAlertRules);
}
