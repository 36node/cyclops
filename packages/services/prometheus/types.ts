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

export type AlertRuleStatus = "ALERTING" | "PENDING" | "NORMAL";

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
  alerts?: PrometheusRuleAlert[];
};

export type PrometheusRuleAlert = {
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  state?: string;
  activeAt?: string;
  value?: string;
};
