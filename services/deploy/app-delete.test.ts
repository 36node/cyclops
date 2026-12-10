import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const deleteMany = (table: string) =>
    vi.fn((args: unknown) => ({ table, args }));
  return {
    db: {
      app: {
        findUnique: vi.fn(),
        deleteMany: vi.fn((args: unknown) => ({ table: "app", args })),
      },
      deployment: {
        findMany: vi.fn(),
        deleteMany: deleteMany("deployment"),
      },
      release: { deleteMany: deleteMany("release") },
      targetSecret: { deleteMany: deleteMany("targetSecret") },
      targetConfig: { deleteMany: deleteMany("targetConfig") },
      targetState: { deleteMany: deleteMany("targetState") },
      $transaction: vi.fn(),
    },
    audit: vi.fn(),
    cleanup: vi.fn(),
  };
});

vi.mock("@repo/db", () => ({
  db: mocks.db,
  DeploymentAction: { DEPLOY: "DEPLOY", UNINSTALL: "UNINSTALL" },
  DeploymentStatus: {
    PENDING: "PENDING",
    SUCCEEDED: "SUCCEEDED",
    FAILED: "FAILED",
    TIMEOUT: "TIMEOUT",
  },
  DeployType: { HELM: "HELM" },
}));
vi.mock("./deployment", () => ({
  listDeploymentTargets: vi.fn(async () => []),
}));
vi.mock("./app-cleanup", async (original) => ({
  ...(await original<typeof import("./app-cleanup")>()),
  startAppCleanup: mocks.cleanup,
}));
vi.mock("./environment", () => ({}));
vi.mock("./request", () => ({}));
vi.mock("./audit", () => ({ audit: mocks.audit }));

import { deleteApp } from "./app";

const viewer = { username: "ops", isAdmin: true };
const app = {
  id: "app_abc123",
  key: "app-abc123",
  name: "demo",
  environmentId: "k8s-stage",
  namespace: "u-ops",
  release: "demo-abc123",
  chartRef: "oci://registry.example.com/charts/demo",
  createdBy: "ops",
  createdAt: new Date("2026-12-01T00:00:00Z"),
};
const operation = (action: string, status: string) => ({
  id: "dep-1",
  appId: app.key,
  action,
  status,
  error: null,
  operator: "ops",
  createdAt: new Date("2026-12-02T00:00:00Z"),
  finishedAt: new Date("2026-12-02T00:01:00Z"),
  release: { version: "r1", chartVersion: "1.0.0", manifest: {} },
});

describe("deleteApp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.app.findUnique.mockResolvedValue(app);
    mocks.cleanup.mockResolvedValue(true);
  });

  it("已卸载的应用：版本、操作记录、Secret 登记、变量覆盖、上报状态和应用记录在一个事务里删", async () => {
    mocks.db.deployment.findMany.mockResolvedValue([
      operation("UNINSTALL", "SUCCEEDED"),
    ]);

    await deleteApp(viewer, app.id);

    expect(mocks.db.$transaction).toHaveBeenCalledTimes(1);
    const steps = mocks.db.$transaction.mock.calls[0]?.[0];
    const owned = { where: { appId: "app-abc123" } };
    // 操作记录引用版本，必须先删；应用记录最后删
    expect(steps).toEqual([
      { table: "deployment", args: owned },
      { table: "release", args: owned },
      { table: "targetSecret", args: owned },
      { table: "targetConfig", args: owned },
      {
        table: "targetState",
        args: {
          where: {
            environmentId: "k8s-stage",
            key: "helm.u-ops.demo-abc123",
          },
        },
      },
      { table: "app", args: { where: { id: "app_abc123" } } },
    ]);
    expect(mocks.audit).toHaveBeenCalledWith(
      "app",
      "app_abc123",
      "delete",
      "ops"
    );
  });

  it("没部署过的应用也能删（可能已经录了 Secret，有一条占位版本）", async () => {
    mocks.db.deployment.findMany.mockResolvedValue([]);

    await deleteApp(viewer, app.id);

    expect(mocks.db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("清理未完成时保留记录", async () => {
    mocks.cleanup.mockResolvedValue(false);
    expect(await deleteApp(viewer, app.id)).toBe(false);
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });
  it("agent 清理失败时不删除数据库记录", async () => {
    mocks.cleanup.mockRejectedValue(new Error("offline"));
    await expect(deleteApp(viewer, app.id)).rejects.toThrow("offline");
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });
});
