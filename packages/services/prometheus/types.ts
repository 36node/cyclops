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
  node: string;
  points: NodeMetricPoint[];
};
