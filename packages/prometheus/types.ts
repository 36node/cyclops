export type PrometheusMetric = Record<string, string | undefined>;

export type PrometheusSample = [number, string];

export type PrometheusVectorResult = {
  metric: PrometheusMetric;
  value: PrometheusSample;
};

export type PrometheusMatrixResult = {
  metric: PrometheusMetric;
  values: PrometheusSample[];
};

export type PrometheusQueryResult =
  | {
      resultType: "vector";
      result: PrometheusVectorResult[];
    }
  | {
      resultType: "matrix";
      result: PrometheusMatrixResult[];
    }
  | {
      resultType: "scalar" | "string";
      result: unknown;
    };

export type NodeMetricsRange = "24h" | "7d" | "30d";

export type NodeMetricPoint = {
  t: number;
  v: number;
};

export type NodeMetricSeries = {
  label: string;
  points: NodeMetricPoint[];
};

export type PrometheusRuleState = "firing" | "pending" | "inactive";
export type PrometheusAlertState = PrometheusRuleState;

export type AlertRuleStatus = "ALERTING" | "PENDING" | "NORMAL";
export type AlertStatus = AlertRuleStatus;

export type AlertRule = {
  id: string;
  name: string;
  status: AlertRuleStatus;
  statusLabel: string;
  content?: string;
  occurredAt: string | null;
  severity?: string;
};

export type PrometheusRulesResponse = {
  status: "success" | "error";
  data?: {
    groups?: PrometheusRuleGroup[];
  };
  error?: string;
};

export type PrometheusRuleGroup = {
  name: string;
  file?: string;
  rules?: PrometheusRule[];
};

export type PrometheusRule = {
  name: string;
  type?: string;
  state?: PrometheusRuleState;
  query?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  alerts?: PrometheusAlert[];
};

export type PrometheusAlert = {
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  state?: PrometheusAlertState;
  activeAt?: string;
};

export type Alert = {
  id: string;
  name: string;
  status: AlertStatus;
  statusLabel: string;
  content?: string;
  occurredAt: string | null;
  severity?: string;
  /** 告警说的是谁：Pod 名，没有就是工作负载名；告警不带这些标签时没有 */
  object?: string;
};

export const StateMap: Record<
  PrometheusAlertState | PrometheusRuleState,
  { status: AlertStatus | AlertRuleStatus; statusLabel: string }
> = {
  firing: { status: "ALERTING", statusLabel: "告警中" },
  pending: { status: "PENDING", statusLabel: "判定中" },
  inactive: { status: "NORMAL", statusLabel: "正常" },
} as const;
