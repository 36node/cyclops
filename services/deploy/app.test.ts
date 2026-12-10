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
}));
vi.mock("./deployment", () => ({}));
vi.mock("./environment", () => ({}));
vi.mock("./request", () => ({}));
vi.mock("./audit", () => ({ audit: vi.fn() }));

import { appKey, deriveStatus, newAppId, parseValues } from "./app";
import { AppInvalidError } from "./errors";
import { personalNamespace } from "./namespace";

const APP_ID = /^app_[a-z0-9]{6}$/;

describe("应用实时状态", () => {
  const last = { status: "SUCCEEDED", action: "DEPLOY", error: null } as const;

  it("在线但快照过期时不误报集群离线", () => {
    expect(deriveStatus(last, null, true)).toEqual({
      status: "unknown",
      note: "agent 在线，应用状态尚未上报或已过期，正在重新查询",
    });
    expect(deriveStatus(last, null, false).note).toContain("agent 离线");
  });

  it("agent 确认 release 不存在后显示未安装", () => {
    expect(
      deriveStatus(last, { installed: false, workloads: [] }, true)
    ).toEqual({
      status: "uninstalled",
      note: "agent 已确认集群中未安装此应用",
    });
  });
});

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

describe("personalNamespace", () => {
  it("账号名变成 u- 开头的 K8s 名字", () => {
    expect(personalNamespace("admin")).toBe("u-admin");
    expect(personalNamespace("Zhang.San@x")).toBe("u-zhang-san-x");
  });
});
