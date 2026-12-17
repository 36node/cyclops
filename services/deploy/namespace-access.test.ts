import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    environment: { findMany: vi.fn() },
    app: { groupBy: vi.fn() },
    clusterNamespace: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      createMany: vi.fn(),
    },
    namespacePattern: { findMany: vi.fn() },
  },
}));

vi.mock("@repo/db", () => ({ db: mocks.db }));
vi.mock("./environment", () => ({
  getEnvironmentOrThrow: vi.fn(),
  isEnvironmentOnline: () => true,
  assertNamespacePatternSupport: vi.fn(),
}));
vi.mock("./request", () => ({ requestAgent: vi.fn() }));
vi.mock("./audit", () => ({ audit: vi.fn() }));

const { assertNamespaceAccess, listClusterNamespaces, listUsableNamespaces } =
  await import("./namespace");
const { NamespaceForbiddenError } = await import("./errors");

const alice = { username: "alice", isAdmin: false };
const ops = { username: "ops", isAdmin: true };
const row = (name: string, accounts: string[] = []) => ({
  environmentId: "k8s",
  name,
  accounts,
  pattern: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.db.environment.findMany.mockResolvedValue([{ id: "k8s" }]);
  mocks.db.clusterNamespace.findUnique.mockResolvedValue(null);
  mocks.db.clusterNamespace.findMany.mockResolvedValue([]);
  mocks.db.clusterNamespace.createMany.mockResolvedValue({ count: 0 });
  mocks.db.namespacePattern.findMany.mockResolvedValue([]);
});

it("命名空间列表只取管理字段，不读取或返回后台同步状态", async () => {
  mocks.db.clusterNamespace.findMany.mockResolvedValue([
    {
      ...row("team"),
      owner: "alice",
      registryMigrationPending: false,
      registryVersion: 3,
      registrySyncedVersion: 1,
      registryError: "internal",
    },
  ]);
  mocks.db.app.groupBy.mockResolvedValue([
    { namespace: "team", _count: { _all: 1 } },
  ]);
  await expect(listClusterNamespaces(ops, "k8s")).resolves.toEqual([
    {
      name: "team",
      owner: "alice",
      accounts: [],
      apps: 1,
      pattern: null,
      registryMigrationPending: false,
    },
  ]);
  expect(mocks.db.clusterNamespace.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      select: {
        name: true,
        accounts: true,
        owner: true,
        registryMigrationPending: true,
      },
    })
  );
});

describe("能用的命名空间", () => {
  it("账号默认的 u-<账号> 登记时只有它自己，不再记类型", async () => {
    await listUsableNamespaces(alice);
    expect(mocks.db.clusterNamespace.createMany).toHaveBeenCalledWith({
      data: [
        {
          environmentId: "k8s",
          name: "u-alice",
          accounts: ["alice"],
          createdBy: "alice",
          owner: "alice",
        },
      ],
      skipDuplicates: true,
    });
  });

  it("普通账号只查自己在账号里的", async () => {
    await listUsableNamespaces(alice);
    const where = mocks.db.clusterNamespace.findMany.mock.calls[0]?.[0].where;
    expect(where.accounts).toEqual({ has: "alice" });
  });

  it("管理员是全部已登记的", async () => {
    mocks.db.clusterNamespace.findMany.mockResolvedValue([
      row("cyclops-uat"),
      row("u-alice", ["alice"]),
    ]);
    const usable = await listUsableNamespaces(ops);
    const where = mocks.db.clusterNamespace.findMany.mock.calls[0]?.[0].where;
    expect(where.OR).toBeUndefined();
    expect(usable.map((item) => item.name)).toEqual(["cyclops-uat", "u-alice"]);
  });
});

describe("assertNamespaceAccess", () => {
  it("管理员能用任何已登记的，不用在账号里", async () => {
    mocks.db.clusterNamespace.findUnique.mockResolvedValue(row("u-alice"));
    await expect(
      assertNamespaceAccess(ops, "k8s", "u-alice")
    ).resolves.toBeUndefined();
    expect(mocks.db.clusterNamespace.findMany).not.toHaveBeenCalled();
  });

  it("管理员也不能直接用没登记的（要经部署登记）", async () => {
    await expect(
      assertNamespaceAccess(ops, "k8s", "cyclops-uat")
    ).rejects.toBeInstanceOf(NamespaceForbiddenError);
  });

  it("普通账号不在账号里就拒绝", async () => {
    await expect(
      assertNamespaceAccess(alice, "k8s", "cyclops-uat")
    ).rejects.toBeInstanceOf(NamespaceForbiddenError);
  });
});
