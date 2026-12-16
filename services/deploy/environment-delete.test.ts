import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEnvironment } from "./access";
import {
  deleteEnvironment,
  getEnvironmentDeletionBlocker,
} from "./environment-delete";
import {
  AdminRequiredError,
  EnvironmentDeleteBlockedError,
  EnvironmentDeleteConfirmationError,
  EnvironmentExistsError,
  EnvironmentNotFoundError,
} from "./errors";

const mocks = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    environment: { findUnique: vi.fn(), delete: vi.fn(), createMany: vi.fn() },
    clusterNamespace: { deleteMany: vi.fn() },
    configAuditLog: { create: vi.fn(), findFirst: vi.fn() },
  };
  const db = {
    environment: { findUnique: vi.fn() },
    $transaction: vi.fn((work: (client: typeof tx) => Promise<void>) =>
      work(tx)
    ),
  };
  return { db, tx };
});

vi.mock("@repo/db", async (original) => ({
  ...(await original<typeof import("@repo/db")>()),
  db: mocks.db,
}));

const admin = { username: "ops", isAdmin: true };
const id = "k8s-preview";
const input = { id, confirmation: id };
const empty = {
  id,
  status: "OFFLINE",
  revokedAt: null,
  lastSeenAt: null,
  _count: {},
  namespaces: [],
};
const personal = {
  name: "u-ops",
  owner: "ops",
  accounts: ["ops"],
  createdBy: "ops",
  pattern: null,
  registryMigrationPending: false,
  registryError: null,
  registryVersion: 0,
  registrySyncedVersion: -1,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.db.environment.findUnique.mockResolvedValue(empty);
  mocks.tx.environment.findUnique.mockResolvedValue(empty);
});

describe("删除集群登记", () => {
  it("非管理员不能读取删除条件或删除集群", async () => {
    const viewer = { ...admin, isAdmin: false };
    expect(() => getEnvironmentDeletionBlocker(viewer, id)).toThrow(
      AdminRequiredError
    );
    await expect(deleteEnvironment(viewer, input)).rejects.toThrow(
      AdminRequiredError
    );
    expect(mocks.db.environment.findUnique).not.toHaveBeenCalled();
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { id, confirmation: "other" },
    { id: "+", confirmation: "+" },
  ])("在事务前拒绝无效确认 %j", async (value) => {
    await expect(deleteEnvironment(admin, value)).rejects.toThrow(
      EnvironmentDeleteConfirmationError
    );
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    "apps",
    "deployments",
    "targetStates",
    "targetConfigs",
    "targetSecrets",
    "namespaceSecrets",
    "namespacePatterns",
  ])("有 %s 时页面和提交都拒绝", async (kind) => {
    const busy = { ...empty, _count: { [kind]: 1 } };
    mocks.db.environment.findUnique.mockResolvedValue(busy);
    mocks.tx.environment.findUnique.mockResolvedValue(busy);
    const reason = await getEnvironmentDeletionBlocker(admin, id);
    expect(reason).toBeTruthy();
    await expect(deleteEnvironment(admin, input)).rejects.toMatchObject({
      message: reason,
    });
    expect(mocks.tx.environment.delete).not.toHaveBeenCalled();
    expect(mocks.tx.configAuditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    { name: "team" },
    { accounts: ["ops", "dev"] },
    { owner: "dev" },
    { registryMigrationPending: true },
    { registrySyncedVersion: 0 },
    { registryVersion: 1 },
    { registryError: "error" },
  ])("保留有归属、权限或凭证变动的命名空间 %j", async (patch) => {
    mocks.tx.environment.findUnique.mockResolvedValue({
      ...empty,
      namespaces: [{ ...personal, ...patch }],
    });
    await expect(deleteEnvironment(admin, input)).rejects.toThrow(
      EnvironmentDeleteBlockedError
    );
    expect(mocks.tx.clusterNamespace.deleteMany).not.toHaveBeenCalled();
  });

  it("打开页面后 agent 上线，提交时在行锁内复核并拒绝", async () => {
    await expect(getEnvironmentDeletionBlocker(admin, id)).resolves.toBeNull();
    mocks.tx.environment.findUnique.mockResolvedValue({
      ...empty,
      status: "ONLINE",
      lastSeenAt: new Date(),
    });
    await expect(deleteEnvironment(admin, input)).rejects.toThrow(
      "agent 仍在线"
    );
    expect(mocks.tx.$executeRaw).toHaveBeenCalledBefore(
      mocks.tx.environment.findUnique
    );
    expect(mocks.tx.environment.delete).not.toHaveBeenCalled();
  });

  it("重复删除返回集群不存在", async () => {
    mocks.tx.environment.findUnique.mockResolvedValue(null);
    await expect(deleteEnvironment(admin, input)).rejects.toThrow(
      EnvironmentNotFoundError
    );
    expect(mocks.tx.configAuditLog.create).not.toHaveBeenCalled();
  });

  it("删除空集群和未使用的个人登记，同时保留操作人审计", async () => {
    mocks.tx.environment.findUnique.mockResolvedValue({
      ...empty,
      namespaces: [personal],
    });
    await deleteEnvironment(admin, input);
    expect(mocks.tx.clusterNamespace.deleteMany).toHaveBeenCalledWith({
      where: { environmentId: id },
    });
    expect(mocks.tx.environment.delete).toHaveBeenCalledWith({ where: { id } });
    expect(mocks.tx.configAuditLog.create).toHaveBeenCalledWith({
      data: {
        resourceType: "environment",
        resourceId: id,
        operation: "DELETE",
        operatorId: "ops",
        operatorName: "ops",
      },
    });
  });

  it("不能重新登记已删除的 ID，以免继承旧的 MQTT 连接和令牌授权", async () => {
    mocks.tx.environment.createMany.mockResolvedValue({ count: 1 });
    mocks.tx.configAuditLog.findFirst.mockResolvedValue({ id: "deletion" });
    await expect(createEnvironment({ id, type: "helm" })).rejects.toThrow(
      EnvironmentExistsError
    );
    expect(mocks.tx.configAuditLog.findFirst).toHaveBeenCalledWith({
      where: {
        resourceType: "environment",
        resourceId: id,
        operation: "DELETE",
      },
      select: { id: true },
    });
  });
});
