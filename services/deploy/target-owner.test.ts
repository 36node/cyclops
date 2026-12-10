import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = {
  appId: string;
  action: "DEPLOY" | "UNINSTALL";
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "TIMEOUT";
  createdAt: Date;
};

type Where = {
  status?: { not: string } | string;
  action?: string;
  createdAt?: { gt: Date };
};

const state = vi.hoisted(() => ({
  rows: [] as Row[],
  reported: false,
}));

/** 按 assertTargetNotOwnedByAnotherApp 用到的条件在内存里查最近一条 */
function findFirst({ where }: { where: Where }) {
  const match = state.rows
    .filter((row) => {
      if (typeof where.status === "string" && row.status !== where.status) {
        return false;
      }
      if (typeof where.status === "object" && row.status === where.status.not) {
        return false;
      }
      if (where.action && row.action !== where.action) {
        return false;
      }
      if (where.createdAt && row.createdAt <= where.createdAt.gt) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return Promise.resolve(match[0] ?? null);
}

vi.mock("@repo/db", () => ({
  db: {
    deployment: { findFirst },
    targetState: {
      findUnique: () =>
        Promise.resolve(state.reported ? { key: "helm.ns.web" } : null),
    },
  },
  DeploymentAction: { DEPLOY: "DEPLOY", UNINSTALL: "UNINSTALL" },
  DeploymentStatus: {
    PENDING: "PENDING",
    SUCCEEDED: "SUCCEEDED",
    FAILED: "FAILED",
    TIMEOUT: "TIMEOUT",
  },
  DeployType: { HELM: "HELM" },
}));
vi.mock("./connection", () => ({
  assertBrokerConnected: vi.fn(),
  publishCommand: vi.fn(),
}));
vi.mock("./audit", () => ({ audit: vi.fn() }));

const { assertTargetNotOwnedByAnotherApp } = await import("./deployment");
const { TargetOwnedError } = await import("./errors");

const target = { type: "helm" as const, release: "web", namespace: "ns" };
const at = (minute: number) => new Date(Date.UTC(2026, 11, 10, 0, minute));
const check = () => assertTargetNotOwnedByAnotherApp("mine", "k8s", target);

beforeEach(() => {
  state.rows = [];
  state.reported = false;
});

describe("部署目标归属", () => {
  it("别的应用部署成功过：占用", async () => {
    state.rows = [
      {
        appId: "other",
        action: "DEPLOY",
        status: "SUCCEEDED",
        createdAt: at(1),
      },
    ];
    await expect(check()).rejects.toBeInstanceOf(TargetOwnedError);
  });

  it("成功之后又失败了一次：仍然占用", async () => {
    state.rows = [
      {
        appId: "other",
        action: "DEPLOY",
        status: "SUCCEEDED",
        createdAt: at(1),
      },
      { appId: "other", action: "DEPLOY", status: "FAILED", createdAt: at(2) },
    ];
    await expect(check()).rejects.toThrow("已经属于应用 other");
  });

  it("正在部署或超时（agent 可能已经执行）：占用", async () => {
    for (const status of ["PENDING", "TIMEOUT"] as const) {
      state.rows = [
        { appId: "other", action: "DEPLOY", status, createdAt: at(1) },
      ];
      await expect(check()).rejects.toBeInstanceOf(TargetOwnedError);
    }
  });

  it("别的应用已经卸载：不占用", async () => {
    state.rows = [
      {
        appId: "other",
        action: "DEPLOY",
        status: "SUCCEEDED",
        createdAt: at(1),
      },
      {
        appId: "other",
        action: "UNINSTALL",
        status: "SUCCEEDED",
        createdAt: at(2),
      },
    ];
    state.reported = true;
    await expect(check()).resolves.toBeUndefined();
  });

  it("只有失败的部署、集群里也没有这个目标：不占用", async () => {
    state.rows = [
      { appId: "other", action: "DEPLOY", status: "FAILED", createdAt: at(1) },
    ];
    await expect(check()).resolves.toBeUndefined();
  });

  it("只有失败的部署、但 agent 还上报着这个目标（失败的安装留下了 release）：占用", async () => {
    state.rows = [
      { appId: "other", action: "DEPLOY", status: "FAILED", createdAt: at(1) },
    ];
    state.reported = true;
    await expect(check()).rejects.toBeInstanceOf(TargetOwnedError);
  });

  it("卸载之后又失败了一次、agent 上报着这个目标：占用", async () => {
    state.rows = [
      {
        appId: "other",
        action: "UNINSTALL",
        status: "SUCCEEDED",
        createdAt: at(1),
      },
      { appId: "other", action: "DEPLOY", status: "FAILED", createdAt: at(2) },
    ];
    state.reported = true;
    await expect(check()).rejects.toBeInstanceOf(TargetOwnedError);
  });
});
