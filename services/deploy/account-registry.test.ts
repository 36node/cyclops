import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  credentials: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
  },
  namespaces: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  transaction: vi.fn(),
  lock: vi.fn(),
  request: vi.fn(),
  seal: vi.fn(),
  encrypt: vi.fn(() => "encrypted-only"),
  decrypt: vi.fn(() => "test-password"),
  environment: {
    agentFeatures: ["account-registry"],
    publicKey: "public",
    online: true,
  },
}));
vi.mock("@repo/db", () => ({
  db: {
    registryCredential: mocks.credentials,
    clusterNamespace: mocks.namespaces,
    $transaction: mocks.transaction,
  },
}));
vi.mock("@repo/agent-protocol", async (original) => ({
  ...(await original<typeof import("@repo/agent-protocol")>()),
  sealSecret: mocks.seal,
}));
vi.mock("./registry-crypto", () => ({
  encryptRegistryPassword: mocks.encrypt,
  decryptRegistryPassword: mocks.decrypt,
}));
vi.mock("./environment", () => ({
  getEnvironmentOrThrow: () => Promise.resolve(mocks.environment),
  isEnvironmentOnline: () => mocks.environment.online,
}));
vi.mock("./request", () => ({ requestAgent: mocks.request }));
vi.mock("./audit", () => ({ audit: vi.fn() }));

import {
  deleteAccountRegistry,
  listAccountRegistry,
  saveAccountRegistry,
  syncNamespaceRegistry,
  syncPendingRegistry,
  transferNamespaceOwner,
} from "./account-registry";

const viewer = { username: "alice", isAdmin: false };
const row = {
  environmentId: "cluster",
  name: "preview",
  owner: "alice",
  registryVersion: 3,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.environment.online = true;
  mocks.environment.agentFeatures = ["account-registry"];
  mocks.credentials.findUnique.mockResolvedValue(null);
  mocks.credentials.findMany.mockResolvedValue([]);
  mocks.namespaces.findMany.mockResolvedValue([]);
  mocks.namespaces.findUnique.mockResolvedValue(row);
  mocks.namespaces.updateMany.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn({
      $executeRaw: mocks.lock,
      registryCredential: mocks.credentials,
      clusterNamespace: mocks.namespaces,
    })
  );
  mocks.seal.mockResolvedValue({ ciphertext: "sealed" });
  mocks.request.mockResolvedValue({ status: "succeeded" });
});
describe("account registry", () => {
  it("列表只查询当前账号的公开凭证字段，不读取命名空间同步状态", async () => {
    const entry = {
      id: "cred-1",
      host: "harbor.example.com",
      username: "robot",
      updatedAt: new Date("2026-12-17T01:00:00.000Z"),
    };
    mocks.credentials.findMany.mockResolvedValueOnce([entry]);
    expect(await listAccountRegistry(viewer)).toEqual([
      { ...entry, updatedAt: entry.updatedAt.toISOString() },
    ]);
    expect(mocks.credentials.findMany).toHaveBeenCalledWith({
      where: { owner: viewer.username },
      select: { id: true, host: true, username: true, updatedAt: true },
      orderBy: { host: "asc" },
    });
    expect(mocks.namespaces.findMany).not.toHaveBeenCalled();
  });

  it("只写当前账号的加密密码，并在同一事务增加所属命名空间版本", async () => {
    await saveAccountRegistry(viewer, {
      host: "harbor.example.com",
      username: "robot",
      password: "plaintext-test",
    });
    expect(mocks.lock).toHaveBeenCalled();
    const mutation = mocks.credentials.upsert.mock.calls[0]?.[0];
    expect(JSON.stringify(mutation)).not.toContain("plaintext-test");
    expect(mutation.create).toMatchObject({
      owner: "alice",
      ciphertext: "encrypted-only",
    });
    expect(mocks.namespaces.updateMany).toHaveBeenCalledWith({
      where: { owner: "alice" },
      data: { registryVersion: { increment: 1 }, registryError: null },
    });
  });
  it("保存和删除账号凭证都会自动同步归属的命名空间", async () => {
    mocks.namespaces.findMany.mockResolvedValue([row]);
    await saveAccountRegistry(viewer, {
      host: "harbor.example.com",
      username: "robot",
      password: "fixture",
    });
    expect(mocks.namespaces.findMany).toHaveBeenCalledWith({
      where: { owner: "alice" },
    });
    expect(mocks.request).toHaveBeenCalledTimes(1);
    await deleteAccountRegistry(viewer, "harbor.example.com");
    expect(mocks.request).toHaveBeenCalledTimes(2);
    expect(mocks.request).toHaveBeenLastCalledWith(
      "cluster",
      expect.objectContaining({
        action: "registry.sync",
        owner: "alice",
        target: expect.objectContaining({ namespace: "preview" }),
      }),
      expect.anything()
    );
  });

  it("离线时允许保存，下一次心跳自动补齐，不重复发送已完成的版本", async () => {
    mocks.environment.online = false;
    mocks.namespaces.findMany.mockResolvedValue([row]);
    await saveAccountRegistry(viewer, {
      host: "harbor.example.com",
      username: "robot",
      password: "fixture",
    });
    expect(mocks.request).not.toHaveBeenCalled();
    mocks.environment.online = true;
    mocks.namespaces.findMany.mockResolvedValue([
      { ...row, registrySyncedVersion: 2, registryError: "offline" },
      { ...row, name: "done", registrySyncedVersion: 3, registryError: null },
    ]);
    await syncPendingRegistry("cluster");
    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(mocks.namespaces.updateMany).toHaveBeenLastCalledWith({
      where: {
        environmentId: "cluster",
        name: "preview",
        owner: "alice",
        registryVersion: 3,
      },
      data: { registrySyncedVersion: 3, registryError: null },
    });
  });

  it("拒绝超过密文信封容量的账号快照，避免保存成功但永远无法同步", async () => {
    mocks.credentials.findMany.mockResolvedValue(
      Array.from({ length: 8 }, (_, i) => ({
        id: String(i),
        owner: "alice",
        host: `h${i}.example.com`,
        username: "robot",
        ciphertext: "cipher",
      }))
    );
    mocks.decrypt
      .mockReturnValueOnce("x".repeat(16_384))
      .mockReturnValueOnce("x".repeat(16_384))
      .mockReturnValueOnce("x".repeat(16_384))
      .mockReturnValueOnce("x".repeat(16_384));
    await expect(
      saveAccountRegistry(viewer, {
        host: "harbor.example.com",
        username: "robot",
        password: "test",
      })
    ).rejects.toThrow("总量");
    expect(mocks.credentials.upsert).not.toHaveBeenCalled();
  });
  it("全量同步使用归属账号和版本绑定的信封，成功确认用版本 CAS", async () => {
    await syncNamespaceRegistry("cluster", "preview");
    expect(mocks.credentials.findMany).toHaveBeenCalledWith({
      where: { owner: "alice" },
      orderBy: { host: "asc" },
    });
    expect(mocks.seal).toHaveBeenCalledWith(
      "public",
      expect.objectContaining({
        envId: "cluster",
        namespace: "preview",
        name: '["alice",3]',
      }),
      "[]"
    );
    expect(mocks.request).toHaveBeenCalledWith(
      "cluster",
      expect.objectContaining({
        action: "registry.sync",
        owner: "alice",
        version: 3,
      }),
      expect.anything()
    );
    expect(mocks.namespaces.updateMany).toHaveBeenCalledWith({
      where: {
        environmentId: "cluster",
        name: "preview",
        owner: "alice",
        registryVersion: 3,
      },
      data: { registrySyncedVersion: 3, registryError: null },
    });
  });
  it("未设置归属账号时不会下发凭证，设置归属后自动同步", async () => {
    mocks.namespaces.findUnique.mockResolvedValueOnce({ ...row, owner: null });
    await expect(syncNamespaceRegistry("cluster", "preview")).rejects.toThrow(
      "归属账号"
    );
    expect(mocks.credentials.findMany).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
    await transferNamespaceOwner(
      { username: "ops", isAdmin: true },
      "cluster",
      "preview",
      row.owner
    );
    expect(mocks.namespaces.update).toHaveBeenCalledWith({
      where: {
        environmentId_name: { environmentId: "cluster", name: "preview" },
      },
      data: {
        owner: row.owner,
        registryVersion: { increment: 1 },
        registryError: null,
      },
    });
    expect(mocks.request).toHaveBeenCalledWith(
      "cluster",
      expect.objectContaining({ action: "registry.sync", owner: row.owner }),
      expect.anything()
    );
  });
  it("离线时记录同步错误，不下发凭证", async () => {
    mocks.environment.online = false;
    await expect(syncNamespaceRegistry("cluster", "preview")).rejects.toThrow(
      "离线"
    );
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.namespaces.updateMany).toHaveBeenCalledWith({
      where: {
        environmentId: "cluster",
        name: "preview",
        registryVersion: row.registryVersion,
      },
      data: { registryError: expect.stringContaining("离线") },
    });
  });
  it("普通成员不能转让归属", async () => {
    await expect(
      transferNamespaceOwner(viewer, "cluster", "preview", "bob")
    ).rejects.toThrow("管理员");
    expect(mocks.namespaces.update).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
