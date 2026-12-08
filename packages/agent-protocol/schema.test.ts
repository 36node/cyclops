import { describe, expect, it } from "vitest";

import { commandSchema, isReady, PROTOCOL_VERSION } from "./schema";
import { createTopics } from "./topics";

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
  it("默认前缀 cyclops，生成和解析一致", () => {
    const topics = createTopics();
    expect(topics.result("local-k8s", "r1")).toBe(
      "cyclops/env/local-k8s/result/r1"
    );
    expect(topics.parse(topics.result("local-k8s", "r1"))).toEqual({
      kind: "result",
      envId: "local-k8s",
      requestId: "r1",
    });
    expect(topics.parse(topics.presence("e"))).toEqual({
      kind: "presence",
      envId: "e",
    });
    expect(topics.parse(topics.state("e", "helm.a.b"))).toEqual({
      kind: "state",
      envId: "e",
      key: "helm.a.b",
    });
    expect(topics.parse("other/env/e/presence")).toBeUndefined();
  });

  it("自定义前缀只解析自己的 topic", () => {
    const mine = createTopics("cyclops-wt1");
    expect(mine.cmd("e")).toBe("cyclops-wt1/env/e/cmd");
    expect(mine.parse("cyclops-wt1/env/e/cmd")).toEqual({
      kind: "cmd",
      envId: "e",
    });
    expect(mine.parse(createTopics().cmd("e"))).toBeUndefined();
    expect(createTopics().parse(mine.cmd("e"))).toBeUndefined();
  });

  it("层数不对的 topic 不解析", () => {
    const topics = createTopics();
    expect(topics.parse("cyclops/env/e/log")).toBeUndefined();
    expect(topics.parse("cyclops/env/e/presence/x")).toBeUndefined();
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

describe("chooseChartVersion", () => {
  const list = ["2.0.0", "1.0.0"];
  it("chart 换了：选最新的；读不到时保留手填的，不带上一个 chart 列表里选的", async () => {
    const { chooseChartVersion } = await import("./namespace");
    const changed = { chartChanged: true, pickedFromList: false };
    expect(
      chooseChartVersion({ ...changed, current: "1.0.0", versions: list })
    ).toBe("2.0.0");
    expect(
      chooseChartVersion({ ...changed, current: "9.9.9", versions: [] })
    ).toBe("9.9.9");
    expect(
      chooseChartVersion({
        chartChanged: true,
        pickedFromList: true,
        current: "1.0.0",
        versions: [],
      })
    ).toBe("");
  });

  it("只换了集群或命名空间：已选的、手填的、先不部署都不动", async () => {
    const { chooseChartVersion } = await import("./namespace");
    const same = { chartChanged: false, pickedFromList: true };
    expect(
      chooseChartVersion({ ...same, current: "1.0.0", versions: list })
    ).toBe("1.0.0");
    expect(
      chooseChartVersion({ ...same, current: "1.0.0", versions: [] })
    ).toBe("1.0.0");
    expect(
      chooseChartVersion({
        ...same,
        current: "__none__",
        versions: list,
        keep: ["__none__"],
      })
    ).toBe("__none__");
    // 新列表里没有它：下拉框显示不了，换成最新的
    expect(
      chooseChartVersion({ ...same, current: "0.1.0", versions: list })
    ).toBe("2.0.0");
  });
});
