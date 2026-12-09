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

  it("版本分组：正式是一组，「名字.编号」按名字分组，其他都是构建", async () => {
    const { versionGroup } = await import("./namespace");
    expect(versionGroup("3.12.0")).toBe("");
    expect(versionGroup("3.13.0-rc.1")).toBe("rc");
    expect(versionGroup("3.14.0-rc.12")).toBe("rc");
    expect(versionGroup("3.2.0-pilot.2")).toBe("pilot");
    expect(versionGroup("3.12.0-pr-22.7")).toBe("pr-22");
    expect(versionGroup("3.12.0-sha-0123456")).toBeNull();
    expect(versionGroup("0.0.0-main")).toBeNull();
    expect(versionGroup("3.13.0-7")).toBeNull();
    expect(versionGroup("随手填的")).toBeNull();
  });

  it("各有上限：构建再多也不把正式版本挤出列表", async () => {
    const { pickChartVersions, versionGroup, MAX_CHART_VERSIONS } =
      await import("./namespace");
    const builds = Array.from(
      { length: 200 },
      (_, i) => `9.0.0-sha-${String(i).padStart(7, "a")}`
    );
    const candidates = Array.from({ length: 30 }, (_, i) => `9.0.0-rc.${i}`);
    const pilots = Array.from({ length: 30 }, (_, i) => `9.0.0-pilot.${i}`);
    const nightlies = Array.from(
      { length: 30 },
      (_, i) => `9.0.0-nightly.${i}`
    );
    const releases = Array.from({ length: 60 }, (_, i) => `1.${i}.0`);
    const picked = pickChartVersions([
      ...builds,
      ...candidates,
      ...pilots,
      ...nightlies,
      ...releases,
    ]);
    const count = (group: string | null) =>
      picked.filter((item) => versionGroup(item) === group).length;
    expect(count("")).toBe(50);
    expect(count(null)).toBe(50);
    // 每个预发布组最多 20 个，所有预发布加起来最多 50 个
    expect(count("rc")).toBe(20);
    expect(count("rc") + count("pilot") + count("nightly")).toBe(50);
    expect(picked.length).toBeLessThanOrEqual(MAX_CHART_VERSIONS);
    // 留下的是各组里最新的
    expect(picked).toContain("1.59.0");
    expect(picked).not.toContain("1.9.0");
    expect(picked).toContain("9.0.0-rc.29");
    expect(picked).not.toContain("9.0.0-rc.9");
  });

  const mixed = [
    "3.13.0-rc.2",
    "3.13.0-rc.1",
    "3.12.0",
    "3.12.0-sha-0123456",
    "3.11.0",
    "3.10.0",
    "3.2.0-pilot.10",
    "3.2.0-pilot.2",
    "0.0.0-main",
  ];

  it("只和同组比：构建不比，正式和各种预发布各比各的", async () => {
    const { compareChartVersion, pickChartVersions } = await import(
      "./namespace"
    );
    const versions = pickChartVersions(mixed);
    expect(versions).toEqual(mixed);
    // 正式版本看不到 rc 和构建
    expect(compareChartVersion("3.12.0", versions)).toEqual({
      latest: "3.12.0",
      behind: 0,
      upgrade: null,
    });
    expect(compareChartVersion("3.10.0", versions)).toEqual({
      latest: "3.12.0",
      behind: 2,
      upgrade: "3.12.0",
    });
    expect(compareChartVersion("3.13.0-rc.1", versions)).toEqual({
      latest: "3.13.0-rc.2",
      behind: 1,
      upgrade: "3.13.0-rc.2",
    });
    expect(compareChartVersion("3.2.0-pilot.2", versions)).toEqual({
      latest: "3.2.0-pilot.10",
      behind: 1,
      upgrade: "3.2.0-pilot.10",
    });
    // 构建：原来 0.0.0-main 会被报成落后于所有正式版本
    for (const build of [
      "0.0.0-main",
      "3.12.0-sha-0123456",
      "0.0.0-input-ab",
    ]) {
      expect(compareChartVersion(build, versions)).toEqual({
        latest: null,
        behind: null,
        upgrade: null,
      });
    }
    // 还没部署过：告诉他最新的正式版本，但谈不上升级
    expect(compareChartVersion(null, versions)).toEqual({
      latest: "3.12.0",
      behind: null,
      upgrade: null,
    });
    // 当前版本不在列表里：比列表新就不提示升级，比列表旧才提示
    expect(compareChartVersion("3.99.0", versions).upgrade).toBeNull();
    expect(compareChartVersion("3.1.0", versions)).toEqual({
      latest: "3.12.0",
      behind: null,
      upgrade: "3.12.0",
    });
    // 列表里没有同组的
    expect(compareChartVersion("3.12.0", ["0.0.0-main"]).latest).toBeNull();
  });

  it("版本表每一行的操作：同组里才有升级和回滚", async () => {
    const { chartVersionActions } = await import("./namespace");
    const of = (current: string | null) =>
      Object.fromEntries(chartVersionActions(current, mixed));
    const allDeploy = Object.fromEntries(mixed.map((v) => [v, "deploy"]));
    // 正式版本在中间：更新的正式版本是升级，更旧的是回滚，其他组不分新旧
    expect(of("3.11.0")).toEqual({
      ...allDeploy,
      "3.12.0": "upgrade",
      "3.11.0": "redeploy",
      "3.10.0": "rollback",
    });
    // 已经是同组最新：没有升级
    expect(of("3.12.0")).toEqual({
      ...allDeploy,
      "3.12.0": "redeploy",
      "3.11.0": "rollback",
      "3.10.0": "rollback",
    });
    expect(of("3.13.0-rc.1")).toEqual({
      ...allDeploy,
      "3.13.0-rc.2": "upgrade",
      "3.13.0-rc.1": "redeploy",
    });
    // 构建：只有自己是重新部署
    expect(of("0.0.0-main")).toEqual({
      ...allDeploy,
      "0.0.0-main": "redeploy",
    });
    // 当前版本不在列表里：只知道能不能升级，不知道哪些更旧
    expect(of("3.1.0")).toEqual({ ...allDeploy, "3.12.0": "upgrade" });
    expect(of("3.99.0")).toEqual(allDeploy);
    // 还没部署过
    expect(of(null)).toEqual(allDeploy);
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
  it("默认选最新的正式版本，不选排在前面的发版候选和构建；没有正式版本才退回第一个", async () => {
    const { chooseChartVersion } = await import("./namespace");
    const changed = { chartChanged: true, pickedFromList: false, current: "" };
    expect(
      chooseChartVersion({
        ...changed,
        versions: ["3.0.0-rc.1", "2.0.0", "2.0.0-sha-abcdef0", "1.0.0"],
      })
    ).toBe("2.0.0");
    expect(chooseChartVersion({ ...changed, versions: ["0.0.0-main"] })).toBe(
      "0.0.0-main"
    );
  });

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
