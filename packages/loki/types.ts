export type LogEntry = {
  tsNs: string;
  line: string;
  stream?: Record<string, string>;
};

export type LokiLabelsResponse = {
  status: "success";
  data: string[];
};

export type LokiLabelValuesResponse = {
  status: "success";
  /** 没有值时 Loki 不返回这个字段 */
  data?: string[];
};

export type LokiSeriesResponse = {
  status: "success";
  data?: Record<string, string>[];
};

export type LokiDetectedLabel = {
  label: string;
  cardinality: number;
};

export type LokiDetectedLabelsResponse = {
  detectedLabels: LokiDetectedLabel[];
};

export type LokiQueryRangeStream = {
  stream: Record<string, string>;
  values: [string, string][];
};

export type LokiQueryRangeResponse = {
  status: "success";
  data: {
    resultType: "streams";
    result: LokiQueryRangeStream[];
  };
};

export type LokiQueryDirection = "forward" | "backward";

export type HostnameLocation = "stream-label" | "metadata" | "missing";

export type LogQueryMode = "pod-stream" | "pod-metadata" | "service";
