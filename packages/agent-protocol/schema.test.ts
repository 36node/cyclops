import { describe, expect, it } from "vitest";

import { commandSchema, isReady, PROTOCOL_VERSION } from "./schema";
import { parseTopic, topics } from "./topics";

const base = {
  protocol: PROTOCOL_VERSION,
  requestId: "req_12345678",
  issuedAt: "2026-11-25T10:00:00.000Z",
  expiresAt: "2026-11-25T10:05:00.000Z",
};

describe("commandSchema", () => {
  it("accepts a helm deploy", () => {
    const parsed = commandSchema.parse({
      ...base,
      action: "deploy",
      target: {
        type: "helm",
        release: "sample-app-uat",
        namespace: "sample-app-uat",
        chart: {
          ref: "oci://localhost:5001/charts/sample-app",
          version: "0.1.0",
        },
      },
    });
    expect(parsed.action).toBe("deploy");
  });

  it("rejects non-oci chart refs and unsafe names", () => {
    const deploy = (target: unknown) =>
      commandSchema.safeParse({ ...base, action: "deploy", target }).success;

    expect(
      deploy({
        type: "helm",
        release: "a",
        namespace: "a",
        chart: { ref: "./local --post-renderer evil", version: "1" },
      })
    ).toBe(false);
    // 只支持 helm（ADR-0003）
    expect(
      deploy({ type: "compose", project: "demo", compose: "services: {}" })
    ).toBe(false);
  });

  it("rejects other protocol versions", () => {
    expect(
      commandSchema.safeParse({
        ...base,
        protocol: PROTOCOL_VERSION + 1,
        action: "status",
        target: { type: "helm", release: "a", namespace: "a" },
      }).success
    ).toBe(false);
  });
});

describe("topics", () => {
  it("round-trips", () => {
    expect(parseTopic(topics.result("local-k8s", "r1"))).toEqual({
      kind: "result",
      envId: "local-k8s",
      requestId: "r1",
    });
    expect(parseTopic(topics.presence("e"))).toEqual({
      kind: "presence",
      envId: "e",
    });
    expect(parseTopic("other/env/e/presence")).toBeUndefined();
  });
});

describe("isReady", () => {
  it("needs every workload ready", () => {
    expect(isReady({ installed: true, workloads: [] })).toBe(false);
    expect(
      isReady({
        installed: true,
        workloads: [
          {
            name: "web",
            kind: "Deployment",
            ready: 1,
            desired: 1,
            instances: [],
          },
        ],
      })
    ).toBe(true);
  });
});

describe("mergeValues", () => {
  it("merges objects deeply and replaces arrays", async () => {
    const { mergeValues } = await import("./manifest");
    expect(
      mergeValues(
        { web: { replicas: 1, image: { tag: "a" } }, list: [1, 2] },
        { web: { image: { tag: "b" } }, list: [3] }
      )
    ).toEqual({ web: { replicas: 1, image: { tag: "b" } }, list: [3] });
  });
});

describe("chartRegistryHost", () => {
  it("取出仓库地址，带端口，统一成小写", async () => {
    const { chartRegistryHost } = await import("./namespace");
    expect(chartRegistryHost("oci://Harbor.Example.com/a/b")).toBe(
      "harbor.example.com"
    );
    expect(chartRegistryHost("oci://registry.local:5000/charts/app")).toBe(
      "registry.local:5000"
    );
    expect(chartRegistryHost("oci://user@evil.io/charts/app")).toBeNull();
    expect(chartRegistryHost("https://example.com/charts/app")).toBeNull();
    expect(chartRegistryHost("oci://example.com")).toBeNull();
  });
});

describe("chart versions", () => {
  it("挑出版本号并按新旧排序：正式版在它的预发布版之后，latest 之类不算", async () => {
    const { pickChartVersions } = await import("./namespace");
    expect(
      pickChartVersions([
        "latest",
        "1.2.0",
        "1.10.0",
        "3.2.0-pilot.2",
        "3.2.0-pilot.10",
        "3.2.0",
        "sha256-abc.sig",
        "1.2.0",
      ])
    ).toEqual(["3.2.0", "3.2.0-pilot.10", "3.2.0-pilot.2", "1.10.0", "1.2.0"]);
  });

  it("chart 地址拆成仓库地址和路径", async () => {
    const { chartLocation } = await import("./namespace");
    expect(chartLocation("oci://Harbor.Example.com/team/charts/app")).toEqual({
      host: "harbor.example.com",
      repository: "team/charts/app",
    });
    expect(chartLocation("oci://harbor.example.com/")).toBeNull();
    expect(chartLocation("oci://harbor.example.com/a/../b")).toBeNull();
    expect(chartLocation("https://harbor.example.com/a")).toBeNull();
  });

  it("chart.versions 是合法指令", () => {
    const parsed = commandSchema.safeParse({
      ...base,
      action: "chart.versions",
      target: { type: "helm", release: "chart-versions", namespace: "u-me" },
      chart: { ref: "oci://harbor.example.com/team/charts/app" },
    });
    expect(parsed.success).toBe(true);
  });
});
