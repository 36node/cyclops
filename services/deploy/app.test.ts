import { describe, expect, it, vi } from "vitest";

vi.mock("@repo/db", () => ({
  db: {},
  DeploymentAction: { DEPLOY: "DEPLOY", UNINSTALL: "UNINSTALL" },
  DeploymentStatus: {
    PENDING: "PENDING",
    SUCCEEDED: "SUCCEEDED",
    FAILED: "FAILED",
    TIMEOUT: "TIMEOUT",
  },
  DeployType: { HELM: "HELM" },
  NamespaceKind: { PERSONAL: "PERSONAL", SHARED: "SHARED" },
}));
vi.mock("../container", () => ({ listTags: vi.fn() }));
vi.mock("./deployment", () => ({}));
vi.mock("./environment", () => ({}));
vi.mock("./request", () => ({}));
vi.mock("./audit", () => ({ audit: vi.fn() }));

import { appKey, newAppId, parseChartRef, parseValues } from "./app";
import { AppInvalidError } from "./errors";
import { personalNamespace } from "./namespace";

const APP_ID = /^app_[a-z0-9]{6}$/;

describe("应用 id", () => {
  it("是 app_ 加 6 位小写字母数字，内部标识把下划线换成连字符", () => {
    const id = newAppId();
    expect(id).toMatch(APP_ID);
    expect(appKey(id)).toBe(`app-${id.slice(4)}`);
  });
});

describe("parseValues", () => {
  it("空内容和只有注释都算没有覆盖值", () => {
    expect(parseValues("")).toEqual({});
    expect(parseValues("# 全部用默认值\n")).toEqual({});
  });

  it("解析成对象", () => {
    expect(parseValues("a:\n  b: 1\nc: x")).toEqual({ a: { b: 1 }, c: "x" });
  });

  it("最外层不是键值对或者 YAML 不合法时报错", () => {
    expect(() => parseValues("- a\n- b")).toThrow(AppInvalidError);
    expect(() => parseValues("just text")).toThrow(AppInvalidError);
    expect(() => parseValues("a: [1, 2")).toThrow(AppInvalidError);
  });
});

describe("parseChartRef", () => {
  it("拆出仓库、项目和 chart 路径", () => {
    expect(
      parseChartRef("oci://harbor.36node.com/mekong-next/charts/bus-chart")
    ).toEqual({
      host: "harbor.36node.com",
      project: "mekong-next",
      repo: "charts/bus-chart",
    });
  });

  it("不是 oci 地址或者缺路径时返回 null", () => {
    expect(parseChartRef("https://example.com/chart")).toBeNull();
    expect(parseChartRef("oci://harbor.36node.com/only-project")).toBeNull();
  });
});

describe("personalNamespace", () => {
  it("账号名变成 u- 开头的 K8s 名字", () => {
    expect(personalNamespace("admin")).toBe("u-admin");
    expect(personalNamespace("Zhang.San@x")).toBe("u-zhang-san-x");
  });
});
