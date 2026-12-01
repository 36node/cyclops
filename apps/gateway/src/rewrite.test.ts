import protobuf from "protobufjs";
import { describe, expect, it } from "vitest";

import {
  rewriteLokiPush,
  rewriteRemoteWrite,
  rewriteStreamLabels,
} from "./rewrite";
import { WireError } from "./wire";

// 用 protobufjs 独立编解码来核对：改写器自己不依赖它
const root = protobuf.parse(`
syntax = "proto3";
message Label { string name = 1; string value = 2; }
message Sample { double value = 1; int64 timestamp = 2; }
message Exemplar { repeated Label labels = 1; double value = 2; int64 timestamp = 3; }
message Histogram { uint64 count_int = 1; double sum = 3; sint32 schema = 4; int64 timestamp = 15; }
message TimeSeries {
  repeated Label labels = 1;
  repeated Sample samples = 2;
  repeated Exemplar exemplars = 3;
  repeated Histogram histograms = 4;
}
message MetricMetadata { int32 type = 1; string metric_family_name = 2; string help = 4; }
message WriteRequest {
  repeated TimeSeries timeseries = 1;
  repeated MetricMetadata metadata = 3;
}
message Timestamp { int64 seconds = 1; int32 nanos = 2; }
message Entry { Timestamp timestamp = 1; string line = 2; repeated Label structuredMetadata = 3; }
message Stream { string labels = 1; repeated Entry entries = 2; uint64 hash = 3; }
message PushRequest { repeated Stream streams = 1; }
`).root;
const WriteRequest = root.lookupType("WriteRequest");
const PushRequest = root.lookupType("PushRequest");

type Decoded = Record<string, unknown>;
const decode = (type: protobuf.Type, bytes: Uint8Array) =>
  type.toObject(type.decode(bytes), {
    longs: Number,
    defaults: true,
  }) as Decoded;
const encode = (type: protobuf.Type, value: Decoded) =>
  type.encode(type.fromObject(value)).finish();

const label = (name: string, value: string) => ({ name, value });

describe("rewriteRemoteWrite", () => {
  const request = {
    timeseries: [
      {
        labels: [
          label("__name__", "up"),
          label("cluster", "k8s-prod"),
          label("instance", "a:9100"),
        ],
        samples: [
          { value: 1, timestamp: 1_764_000_000_000 },
          { value: 0.5, timestamp: 1_764_000_015_000 },
        ],
        exemplars: [
          {
            labels: [label("trace_id", "abc")],
            value: 2,
            timestamp: 1_764_000_000_001,
          },
        ],
        histograms: [
          { countInt: 7, sum: 3.5, schema: -2, timestamp: 1_764_000_000_002 },
        ],
      },
      {
        // 没有环境标签，且所有标签都排在 cluster 之前
        labels: [label("__name__", "node_load1"), label("a", "b")],
        samples: [{ value: -1, timestamp: -5 }],
        exemplars: [],
        histograms: [],
      },
      {
        // 采集端重复填了两次环境标签
        labels: [
          label("cluster", "x"),
          label("cluster", "y"),
          label("zone", "z"),
        ],
        samples: [],
        exemplars: [],
        histograms: [],
      },
    ],
    metadata: [{ type: 2, metricFamilyName: "up", help: "是否在线" }],
  };

  const output = decode(
    WriteRequest,
    rewriteRemoteWrite(encode(WriteRequest, request), "local-k8s")
  ) as typeof request;

  it("每条序列只有一个环境标签，值是 agent 的环境", () => {
    for (const series of output.timeseries) {
      const values = series.labels.filter((item) => item.name === "cluster");
      expect(values).toEqual([label("cluster", "local-k8s")]);
    }
  });

  it("标签保持有序", () => {
    for (const series of output.timeseries) {
      const names = series.labels.map((item) => item.name);
      expect(names).toEqual([...names].sort());
    }
    expect(output.timeseries[1]?.labels.map((item) => item.name)).toEqual([
      "__name__",
      "a",
      "cluster",
    ]);
  });

  it("样本、exemplar、直方图、元数据原样保留", () => {
    output.timeseries.forEach((series, index) => {
      const input = request.timeseries[index];
      expect(series.samples).toEqual(input?.samples);
      expect(series.exemplars).toEqual(input?.exemplars);
      expect(series.histograms).toEqual(input?.histograms);
      expect(series.labels.filter((item) => item.name !== "cluster")).toEqual(
        input?.labels.filter((item) => item.name !== "cluster")
      );
    });
    expect(output.metadata).toEqual(request.metadata);
  });

  it("空请求体和损坏的请求体", () => {
    expect(rewriteRemoteWrite(new Uint8Array(), "e")).toEqual(new Uint8Array());
    expect(() =>
      rewriteRemoteWrite(Uint8Array.from([0x0a, 0x7f, 0x01]), "e")
    ).toThrow(WireError);
  });
});

describe("rewriteStreamLabels", () => {
  it("覆盖采集端填的环境标签", () => {
    expect(
      rewriteStreamLabels('{cluster="k8s-prod", job="a"}', "dengbao-01")
    ).toBe('{cluster="dengbao-01", job="a"}');
  });

  it("没有标签时只有环境标签", () => {
    expect(rewriteStreamLabels("{}", "e1")).toBe('{cluster="e1"}');
  });

  it("值里有转义引号、逗号和花括号", () => {
    const input = String.raw`{app="a\"b, c}", cluster="x", path="C:\\tmp\\", zone="z"}`;
    expect(rewriteStreamLabels(input, "e1")).toBe(
      String.raw`{app="a\"b, c}", cluster="e1", path="C:\\tmp\\", zone="z"}`
    );
  });

  it("值里伪造的 cluster 不会被当成标签", () => {
    const input = String.raw`{app="x\", cluster=\"k8s-prod"}`;
    expect(rewriteStreamLabels(input, "e1")).toBe(
      String.raw`{app="x\", cluster=\"k8s-prod", cluster="e1"}`
    );
  });

  it("格式不对时拒绝", () => {
    for (const bad of [
      "",
      "job=a",
      '{job="a"',
      '{job="a" x="b"}',
      "{job=a}",
      '{1a="b"}',
    ]) {
      expect(() => rewriteStreamLabels(bad, "e1")).toThrow(WireError);
    }
  });
});

describe("rewriteLokiPush", () => {
  it("改写每个流的标签、去掉 hash、保留日志条目", () => {
    const request = {
      streams: [
        {
          labels: '{cluster="k8s-prod", container="web"}',
          entries: [
            {
              timestamp: { seconds: 1_764_000_000, nanos: 5 },
              line: '日志 {cluster="x"}',
              structuredMetadata: [label("trace", "t1")],
            },
          ],
          hash: 12_345,
        },
        { labels: '{job="docker"}', entries: [], hash: 0 },
      ],
    };
    const output = decode(
      PushRequest,
      rewriteLokiPush(encode(PushRequest, request), "local-docker")
    ) as typeof request;

    expect(output.streams.map((stream) => stream.labels)).toEqual([
      '{cluster="local-docker", container="web"}',
      '{cluster="local-docker", job="docker"}',
    ]);
    expect(output.streams.map((stream) => stream.hash)).toEqual([0, 0]);
    expect(output.streams[0]?.entries).toEqual(request.streams[0]?.entries);
  });
});
