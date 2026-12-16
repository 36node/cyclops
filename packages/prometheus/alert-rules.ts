import { createHash } from "node:crypto";

import { promFetch } from "./client";
import type { ClusterScope } from "./scope";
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

/**
 * 告警实例属于哪个集群看它的 cluster 标签；没有这个标签的算管理集群的
 * （管理集群自己的数据不经过网关，没有标签）。
 */
function inCluster(alert: PrometheusAlert, cluster?: ClusterScope) {
  if (!cluster) {
    return true;
  }
  const label = alert.labels?.cluster;
  return label ? label === cluster.id : cluster.local;
}

/** 规则在这个集群里的状态：只看属于这个集群的告警实例 */
function ruleStateIn(
  alerts: PrometheusAlert[]
): PrometheusRuleState | undefined {
  if (alerts.some((alert) => alert.state === "firing")) {
    return "firing";
  }
  if (alerts.some((alert) => alert.state === "pending")) {
    return "pending";
  }
  return "inactive";
}

function toAlertRule(
  rule: PrometheusRule,
  group: PrometheusRuleGroup,
  cluster?: ClusterScope
): AlertRule {
  const alerts = (rule.alerts ?? []).filter((alert) =>
    inCluster(alert, cluster)
  );
  const { status, statusLabel } = toStatus(
    cluster ? ruleStateIn(alerts) : rule.state
  );
  const occurredAt = getEarliestActiveAt(alerts);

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

async function fetchRules(
  signal?: AbortSignal
): Promise<PrometheusRuleGroup[]> {
  const response = await promFetch<PrometheusRulesResponse>(
    PROMETHEUS_RULES_PATH,
    undefined,
    signal
  );

  if (response.status !== "success") {
    throw new Error(response.error || "Prometheus rules query failed");
  }

  return response.data?.groups ?? [];
}

export async function listAlertRules(
  cluster?: ClusterScope
): Promise<AlertRule[]> {
  const data = await fetchRules();

  const rules =
    data?.flatMap((group) =>
      (group.rules ?? [])
        .filter(
          (rule) => rule.type === "alerting" && rule.labels?.severity !== "none"
        )
        .map((rule) => toAlertRule(rule, group, cluster))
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

function toAlert(alert: PrometheusAlert, ruleSeverity?: string): Alert {
  const { status, statusLabel } = toStatus(alert.state);

  return {
    id: labelsToId(alert.labels),
    name: alert.labels?.alertname ?? "",
    status,
    statusLabel,
    content: alert.annotations?.description,
    severity: alert.labels?.severity ?? ruleSeverity,
    occurredAt: alert.activeAt ?? null,
    object:
      alert.labels?.pod ??
      alert.labels?.deployment ??
      alert.labels?.statefulset ??
      alert.labels?.job_name,
  };
}

export async function listAlerts(
  groupName: string,
  ruleName: string,
  cluster?: ClusterScope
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
      acc.push(
        ...rule.alerts
          .filter((alert) => inCluster(alert, cluster))
          .map((alert) => toAlert(alert, rule.labels?.severity))
      );
    }
    return acc;
  }, []);

  return alerts.sort(sortRuleOrAlert);
}

/** 按标签筛选正在触发或等待中的告警实例（跨全部规则） */
export async function listAlertsWhere(
  match: (labels: Record<string, string>) => boolean,
  cluster?: ClusterScope,
  signal?: AbortSignal
): Promise<Alert[]> {
  const data = await fetchRules(signal);
  return data
    .flatMap((group) => group.rules ?? [])
    .filter(
      (rule) => rule.type === "alerting" && rule.labels?.severity !== "none"
    )
    .flatMap((rule) =>
      (rule.alerts ?? [])
        .filter(
          (alert) => inCluster(alert, cluster) && match(alert.labels ?? {})
        )
        .map((alert) => toAlert(alert, rule.labels?.severity))
    )
    .sort(sortRuleOrAlert);
}
