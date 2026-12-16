/**
 * Prometheus 告警规则与告警实例：admin 的「监控 › 告警」页面通过这里读取，不直连 @repo/prometheus。
 */
export type {
  Alert,
  AlertRule,
  AlertRuleStatus,
  AlertStatus,
} from "@repo/prometheus";
export { listAlertRules, listAlerts } from "@repo/prometheus";

export * from "./cluster-health";
export * from "./instances";
