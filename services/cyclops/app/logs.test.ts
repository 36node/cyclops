import { beforeEach, describe, expect, it, vi } from "vitest";

const loki = vi.hoisted(() => ({
  queryRange: vi.fn(),
  listLabelValues: vi.fn(),
  listSeries: vi.fn(),
}));
vi.mock("@repo/loki", () => loki);

import {
  buildAppLogQuery,
  buildAppLogSelector,
  getAppLogs,
  listAppLogPods,
} from "./logs";

const target = {
  clusterId: "k8s-stage",
  namespace: "u-admin",
  release: "shop",
};
const NOW = new Date("2026-12-05T10:00:00.000Z");
const NOW_NS = `${NOW.getTime()}000000`;

const entry = (tsNs: string, line: string, pod = "shop-web-1") => ({
  tsNs,
  line,
  stream: { pod, container: "web" },
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("buildAppLogSelector", () => {
  it("限定到集群、namespace 和应用的 Pod 名前缀", () => {
    expect(buildAppLogSelector(target)).toBe(
      '{cluster="k8s-stage",namespace="u-admin",pod=~"shop-.*"}'
    );
  });

  it("看一个服务时排除名字更长的兄弟服务", () => {
    expect(
      buildAppLogSelector(target, {
        service: "shop-web",
        workloads: ["shop-web", "shop-web-worker", "shop-api"],
      })
    ).toBe(
      '{cluster="k8s-stage",namespace="u-admin",pod=~"shop-web-.*",pod!~"shop-web-worker-.*"}'
    );
  });

  it("看一个实例时用等值匹配，名字里的点不当正则", () => {
    expect(buildAppLogSelector(target, { instance: "shop-web-1.2" })).toBe(
      '{cluster="k8s-stage",namespace="u-admin",pod="shop-web-1.2"}'
    );
  });

  it("服务名里的点按字面匹配", () => {
    expect(buildAppLogSelector(target, { service: "shop-v1.2" })).toContain(
      'pod=~"shop-v1\\\\.2-.*"'
    );
  });

  it("拒绝不属于这个应用的服务和实例", () => {
    expect(() => buildAppLogSelector(target, { instance: "other-0" })).toThrow(
      "实例不属于这个应用"
    );
    expect(() => buildAppLogSelector(target, { service: "other" })).toThrow(
      "服务不属于这个应用"
    );
  });

  it("拒绝带引号、大括号的名字", () => {
    expect(() =>
      buildAppLogSelector(target, { instance: 'shop-"} or {a="b' })
    ).toThrow("实例名不合法");
    expect(() => buildAppLogSelector({ ...target, clusterId: 'x"}' })).toThrow(
      "集群 id 不合法"
    );
    expect(() =>
      buildAppLogSelector({ ...target, namespace: "U_admin" })
    ).toThrow("namespace 或 release 名不合法");
  });
});

describe("buildAppLogQuery", () => {
  it("没有关键字时只有流选择器", () => {
    expect(buildAppLogQuery(target, { keyword: "  " })).toBe(
      buildAppLogSelector(target)
    );
  });

  it("关键字按字面匹配，不区分大小写", () => {
    expect(buildAppLogQuery(target, { keyword: "fetch failed" })).toBe(
      `${buildAppLogSelector(target)} |~ "(?i)fetch failed"`
    );
  });

  it("关键字里的引号、反斜杠和正则符号都转义", () => {
    // 输入：a"b\c.(d)
    expect(buildAppLogQuery(target, { keyword: 'a"b\\c.(d)' })).toBe(
      `${buildAppLogSelector(target)} |~ "(?i)a\\"b\\\\\\\\c\\\\.\\\\(d\\\\)"`
    );
  });

  it("拒绝太长的关键字", () => {
    expect(() =>
      buildAppLogQuery(target, { keyword: "x".repeat(201) })
    ).toThrow("关键字太长");
  });
});

describe("getAppLogs", () => {
  it("往回查一页，最新的在前，去掉行尾换行", async () => {
    loki.queryRange.mockResolvedValue([
      entry("100", "first\n"),
      entry("200", "second"),
    ]);

    const page = await getAppLogs(target, { range: "1h" }, NOW);

    expect(loki.queryRange).toHaveBeenCalledWith({
      query: buildAppLogSelector(target),
      startNs: `${NOW.getTime() - 3_600_000}000000`,
      endNs: NOW_NS,
      limit: 500,
      direction: "backward",
    });
    expect(page.lines).toEqual([
      { tsNs: "200", pod: "shop-web-1", container: "web", text: "second" },
      { tsNs: "100", pod: "shop-web-1", container: "web", text: "first" },
    ]);
    expect(page.next).toBeNull();
    expect(page.coverage).toBe("ok");
    expect(loki.listLabelValues).not.toHaveBeenCalled();
  });

  it("满一页时给出下一页的位置，记下最早那个时间上有几行", async () => {
    const entries = [
      entry("1000", "a"),
      entry("1000", "b"),
      ...Array.from({ length: 498 }, (_, index) =>
        entry(`${2000 + index}`, `line ${index}`)
      ),
    ];
    loki.queryRange.mockResolvedValue(entries);

    const page = await getAppLogs(target, { range: "1h" }, NOW);

    expect(page.lines).toHaveLength(500);
    expect(page.next).toEqual({ tsNs: "1000", seen: 2 });
  });

  it("下一页从游标的下一纳秒往回取，丢掉已经给过的行", async () => {
    loki.queryRange.mockResolvedValue([
      entry("900", "older"),
      entry("1796464809497869863", "c"),
      entry("1796464809497869863", "a"),
      entry("1796464809497869863", "b"),
    ]);

    const page = await getAppLogs(
      target,
      { range: "1h", cursor: { tsNs: "1796464809497869863", seen: 2 } },
      NOW
    );

    expect(loki.queryRange).toHaveBeenCalledWith(
      expect.objectContaining({
        // 纳秒时间戳超出 Number 的精度，加一不能丢位
        endNs: "1796464809497869864",
        limit: 502,
      })
    );
    expect(page.lines.map((line) => line.text)).toEqual(["c", "older"]);
    expect(page.next).toBeNull();
  });

  it("同一个时间跨了不止两页时，已经给过的行数接着累加", async () => {
    const entries = Array.from({ length: 502 }, () => entry("1000", "same"));
    loki.queryRange.mockResolvedValue(entries);

    const page = await getAppLogs(
      target,
      { range: "1h", cursor: { tsNs: "1000", seen: 2 } },
      NOW
    );

    expect(page.lines).toHaveLength(500);
    expect(page.next).toEqual({ tsNs: "1000", seen: 502 });
  });

  it("同一个时间上超过一页时，带着累加的行数还能接着翻", async () => {
    loki.queryRange.mockResolvedValue([entry("900", "older")]);

    const page = await getAppLogs(
      target,
      { range: "1h", cursor: { tsNs: "1000", seen: 502 } },
      NOW
    );

    expect(loki.queryRange).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 1002 })
    );
    expect(page.lines.map((line) => line.text)).toEqual(["older"]);
  });

  it("拒绝不认识的时间范围", async () => {
    await expect(
      getAppLogs(target, { range: "100y" as never }, NOW)
    ).rejects.toThrow("时间范围不合法");
    expect(loki.queryRange).not.toHaveBeenCalled();
  });

  it("拒绝不合法的翻页位置", async () => {
    await expect(
      getAppLogs(target, { range: "1h", cursor: { tsNs: "1e9", seen: 0 } }, NOW)
    ).rejects.toThrow("翻页位置不合法");
    expect(loki.queryRange).not.toHaveBeenCalled();
  });

  it("没查到时区分：范围里没有、namespace 没采集、集群没采集", async () => {
    loki.queryRange.mockResolvedValue([]);

    loki.listLabelValues.mockResolvedValueOnce(["u-admin", "u-other"]);
    expect((await getAppLogs(target, { range: "1h" }, NOW)).coverage).toBe(
      "empty"
    );
    // 不管选的范围多短，探测都往回看 30 天：安静了几天的 namespace 不算没采集
    expect(loki.listLabelValues).toHaveBeenLastCalledWith("namespace", {
      query: '{cluster="k8s-stage"}',
      startNs: `${NOW.getTime() - 30 * 86_400_000}000000`,
      endNs: NOW_NS,
    });

    loki.listLabelValues.mockResolvedValueOnce(["u-other"]);
    expect((await getAppLogs(target, { range: "7d" }, NOW)).coverage).toBe(
      "namespace-not-collected"
    );

    loki.listLabelValues.mockResolvedValueOnce([]);
    expect((await getAppLogs(target, { range: "1h" }, NOW)).coverage).toBe(
      "cluster-not-collected"
    );
  });

  it("翻到头没有更早的日志时不去探测采集情况", async () => {
    loki.queryRange.mockResolvedValue([entry("1000", "seen")]);

    const page = await getAppLogs(
      target,
      { range: "1h", cursor: { tsNs: "1000", seen: 1 } },
      NOW
    );

    expect(page).toEqual({ lines: [], next: null, coverage: "ok" });
    expect(loki.listLabelValues).not.toHaveBeenCalled();
  });
});

describe("listAppLogPods", () => {
  it("列出有日志的 Pod，去重排序", async () => {
    loki.listSeries.mockResolvedValue([
      { pod: "shop-web-2", container: "web" },
      { pod: "shop-job-1", container: "init" },
      { pod: "shop-job-1", container: "job" },
      { container: "orphan" },
    ]);

    expect(await listAppLogPods(target, "24h", NOW)).toEqual([
      "shop-job-1",
      "shop-web-2",
    ]);
    expect(loki.listSeries).toHaveBeenCalledWith({
      match: buildAppLogSelector(target),
      startNs: `${NOW.getTime() - 86_400_000}000000`,
      endNs: NOW_NS,
    });
  });
});
