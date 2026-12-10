import type { App } from "@repo/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  environment: { id: "cluster", agentFeatures: ["app-cleanup"], online: true },
  app: {
    id: "app_abc123",
    key: "app-abc123",
    environmentId: "cluster",
    namespace: "preview",
    release: "web",
    deletionRequestId: null,
    deletionStartedAt: null,
    deletionError: null,
    deletionFinishedAt: null,
  },
  tx: {
    $executeRaw: vi.fn(),
    app: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
    deployment: { count: vi.fn() },
  },
  db: {
    $transaction: vi.fn(),
    app: {
      updateMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
    },
    deployment: { deleteMany: vi.fn() },
    release: { deleteMany: vi.fn() },
    targetSecret: { deleteMany: vi.fn() },
    targetConfig: { deleteMany: vi.fn() },
    targetState: { deleteMany: vi.fn() },
  },
  publish: vi.fn(),
}));
vi.mock("@repo/db", () => ({
  db: mocks.db,
  DeploymentStatus: { PENDING: "PENDING" },
}));
vi.mock("./environment", () => ({
  getEnvironmentOrThrow: () => Promise.resolve(mocks.environment),
  isEnvironmentOnline: () => mocks.environment.online,
}));
vi.mock("./connection", () => ({
  assertBrokerConnected: vi.fn(),
  publishCommand: mocks.publish,
}));
vi.mock("./audit", () => ({ audit: vi.fn() }));

import {
  assertAppNotDeleting,
  recordAppCleanupResult,
  startAppCleanup,
} from "./app-cleanup";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.environment.online = true;
  mocks.environment.agentFeatures = ["app-cleanup"];
  mocks.tx.app.findUniqueOrThrow.mockResolvedValue(mocks.app);
  mocks.tx.deployment.count.mockResolvedValue(0);
  mocks.db.$transaction.mockImplementation((callback: unknown) =>
    typeof callback === "function" ? callback(mocks.tx) : Promise.resolve()
  );
  mocks.db.app.updateMany.mockResolvedValue({ count: 1 });
  mocks.db.app.findFirst.mockResolvedValue(null);
  mocks.publish.mockResolvedValue(undefined);
});
const app = () => mocks.app as unknown as App;

describe("persistent app cleanup lifecycle", () => {
  it("外部管理应用拒绝清理和修改，不发布指令", async () => {
    await expect(
      startAppCleanup({ ...app(), externallyManaged: true }, "admin")
    ).rejects.toThrow("外部控制端");
    mocks.db.app.findUnique.mockResolvedValue({
      externallyManaged: true,
      deletionStartedAt: null,
    });
    await expect(assertAppNotDeleting("external-app")).rejects.toThrow(
      "外部控制端"
    );
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(mocks.tx.app.update).not.toHaveBeenCalled();
  });
  it("离线或旧 agent 时不写删除标记也不发布", async () => {
    mocks.environment.online = false;
    await expect(startAppCleanup(app(), "alice")).rejects.toThrow();
    mocks.environment.online = true;
    mocks.environment.agentFeatures = [];
    await expect(startAppCleanup(app(), "alice")).rejects.toThrow("升级");
    expect(mocks.tx.app.update).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("先持久化互斥标记，再发送带应用身份的完整清理指令", async () => {
    expect(await startAppCleanup(app(), "alice")).toBe(false);
    expect(mocks.tx.$executeRaw).toHaveBeenCalled();
    expect(mocks.publish).toHaveBeenCalledWith(
      "cluster",
      expect.objectContaining({
        action: "app.cleanup",
        appId: "app-abc123",
        neverDeployed: true,
      }),
      900
    );
    expect(mocks.tx.app.update.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.publish.mock.invocationCallOrder[0] ?? 0
    );
  });
  it("进行中的部署阻止清理", async () => {
    mocks.tx.deployment.count.mockResolvedValue(1);
    await expect(startAppCleanup(app(), "alice")).rejects.toThrow("进行中");
    expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("下发失败保留删除标记，写失败原因以便重试", async () => {
    mocks.publish.mockRejectedValue(new Error("broker disconnected"));
    await expect(startAppCleanup(app(), "alice")).rejects.toThrow(
      "disconnected"
    );
    expect(mocks.db.app.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { deletionError: "清理指令下发失败，请重试" },
      })
    );
    expect(mocks.db.app.deleteMany).not.toHaveBeenCalled();
  });
  it("失败结果按发送集群和 requestId 更新，不清理数据库", async () => {
    await recordAppCleanupResult("cluster", {
      protocol: 1,
      requestId: "cleanup-1",
      action: "app.cleanup",
      status: "failed",
      error: "PVC conflict",
      finishedAt: new Date().toISOString(),
    });
    expect(mocks.db.app.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          environmentId: "cluster",
          deletionRequestId: "cleanup-1",
          deletionFinishedAt: null,
        },
        data: { deletionError: "PVC conflict" },
      })
    );
    expect(mocks.db.app.deleteMany).not.toHaveBeenCalled();
  });
  it("清理完成后才事务清理数据库；重放成功结果安全", async () => {
    mocks.db.app.findFirst.mockResolvedValueOnce(app());
    const result = {
      protocol: 1,
      requestId: "cleanup-1",
      action: "app.cleanup" as const,
      status: "succeeded" as const,
      finishedAt: new Date().toISOString(),
    };
    await recordAppCleanupResult("cluster", result);
    expect(mocks.db.app.deleteMany).toHaveBeenCalledTimes(1);
    await recordAppCleanupResult("cluster", result);
    expect(mocks.db.app.deleteMany).toHaveBeenCalledTimes(1);
  });
  it("删除失败中的应用不能重新部署或写配置", async () => {
    mocks.db.app.findUnique.mockResolvedValue({
      deletionStartedAt: new Date(),
    });
    await expect(assertAppNotDeleting("app-abc123")).rejects.toThrow(
      "不能修改或部署"
    );
  });
});
