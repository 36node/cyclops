import { createHash } from "node:crypto";

import { promFetch } from "./client";
import {
  type Alert,
  type AlertRule,
  type AlertRuleStatus,
  type PrometheusAlert,
  type PrometheusAlertState,
  type PrometheusRule,
  type PrometheusRuleGroup,
  type PrometheusRuleState,
  type PrometheusRulesResponse,
  StateMap,
} from "./types";

const PROMETHEUS_RULES_PATH = "/api/v1/rules";

function toStatus(state?: PrometheusRuleState | PrometheusAlertState) {
  return state ? StateMap[state] : StateMap.inactive;
}

function getEarliestActiveAt(alerts?: PrometheusAlert[]): string | null {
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

function sortRuleOrAlert(
  left: AlertRule | Alert,
  right: AlertRule | Alert
): number {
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

async function fetchRules(): Promise<PrometheusRuleGroup[]> {
  const response = await promFetch<PrometheusRulesResponse>(
    PROMETHEUS_RULES_PATH
  );

  if (response.status !== "success") {
    throw new Error(response.error || "Prometheus rules query failed");
  }

  return response.data?.groups ?? [];
}

export async function listAlertRules(): Promise<AlertRule[]> {
  const data = await fetchRules();

  const rules =
    data?.flatMap((group) =>
      (group.rules ?? [])
        .filter(
          (rule) => rule.type === "alerting" && rule.labels?.severity !== "none"
        )
        .map((rule) => toAlertRule(rule, group))
    ) ?? [];

  return rules.sort(sortRuleOrAlert);
}

function labelsToId(labels: Record<string, string> | undefined): string {
  const str = Object.entries(labels ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}="${v}"`)
    .join(",");
  return createHash("md5").update(str).digest("hex");
}

function toAlert(alert: PrometheusAlert): Alert {
  const { status, statusLabel } = toStatus(alert.state);

  return {
    id: labelsToId(alert.labels),
    name: alert.labels?.alertname ?? "",
    status,
    statusLabel,
    content: alert.annotations?.description,
    occurredAt: alert.activeAt ?? null,
  };
}

export async function listAlerts(
  groupName: string,
  ruleName: string
): Promise<Alert[]> {
  const data = await fetchRules();

  const rules =
    data
      ?.filter((group) => group.name === groupName)
      .flatMap((group) =>
        (group.rules ?? []).filter(
          (rule) =>
            rule.name === ruleName &&
            rule.type === "alerting" &&
            rule.labels?.severity !== "none"
        )
      ) ?? [];

  const alerts = rules.reduce<Alert[]>((acc, rule) => {
    if (rule.alerts) {
      acc.push(...rule.alerts.map(toAlert));
    }
    return acc;
  }, []);

  return alerts.sort(sortRuleOrAlert);
}
