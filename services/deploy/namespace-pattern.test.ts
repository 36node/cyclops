import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const order: string[] = [];
  return {
    order,
    db: {
      environment: { findMany: vi.fn() },
      clusterNamespace: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        groupBy: vi.fn(),
        createMany: vi.fn(),
        update: vi.fn(),
        deleteMany: vi.fn((args: unknown) => {
          order.push("delete-registration");
          return args;
        }),
      },
      namespacePattern: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      namespaceSecret: {
        groupBy: vi.fn(),
        deleteMany: vi.fn((args: unknown) => {
          order.push("delete-secret-records");
          return args;
        }),
      },
      app: { count: vi.fn() },
      $transaction: vi.fn(),
    },
    environment: {
      id: "k8s",
      agentFeatures: ["namespace-patterns"],
      online: true,
    },
    requestAgent: vi.fn(() => {
      order.push("agent");
      return Promise.resolve({ status: "succeeded" });
    }),
    audit: vi.fn(),
  };
});

vi.mock("@repo/db", () => ({
  db: mocks.db,
}));
vi.mock("./environment", async () => {
  const errors = await import("./errors");
  return {
    getEnvironmentOrThrow: () => Promise.resolve(mocks.environment),
    isEnvironmentOnline: (environment: { online: boolean }) =>
      environment.online,
    assertNamespacePatternSupport: (environment: {
      agentFeatures: string[];
    }) => {
      if (!environment.agentFeatures.includes("namespace-patterns")) {
        throw new errors.AgentOutdatedError();
      }
    },
  };
});
vi.mock("./request", () => ({ requestAgent: mocks.requestAgent }));
vi.mock("./audit", () => ({ audit: mocks.audit }));

const {
  createNamespacePattern,
  deleteNamespace,
  listClusterPatterns,
  registerNamespace,
  resolveDeployNamespace,
} = await import("./namespace");
const { NamespaceForbiddenError } = await import("./errors");

const ci = { username: "ci", isAdmin: false };
const ops = { username: "ops", isAdmin: true };
const pattern = (prefix: string, accounts: string[] = ["ci"]) => ({
  environmentId: "k8s",
  prefix,
  accounts,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.environment.agentFeatures = ["namespace-patterns"];
  mocks.environment.online = true;
  mocks.db.environment.findMany.mockResolvedValue([mocks.environment]);
  mocks.db.clusterNamespace.findUnique.mockResolvedValue(null);
  mocks.db.clusterNamespace.findMany.mockResolvedValue([]);
  mocks.db.clusterNamespace.createMany.mockResolvedValue({ count: 1 });
  mocks.db.namespacePattern.findMany.mockResolvedValue([]);
  mocks.db.$transaction.mockImplementation((steps: unknown) =>
    Promise.resolve(steps)
  );
});

describe("取消模式后的命名空间", () => {
  it("旧模式不再授权成员创建动态命名空间", async () => {
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-"),
    ]);
    await expect(
      resolveDeployNamespace(ci, "k8s", "my-app-pr-22")
    ).rejects.toThrow(NamespaceForbiddenError);
    expect(mocks.db.namespacePattern.findMany).not.toHaveBeenCalled();
  });
  it("管理员仍可自动登记普通命名空间", async () => {
    expect(await resolveDeployNamespace(ops, "k8s", "my-app-pr")).toEqual({
      registered: false,
      prefix: null,
    });
    await registerNamespace({
      environmentId: "k8s",
      namespace: "my-app-pr",
      prefix: null,
      operator: "ops",
    });
    expect(mocks.db.clusterNamespace.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ owner: "ops", accounts: [] })],
      })
    );
  });
  it("旧模式写入入口拒绝，列表为空", async () => {
    await expect(
      createNamespacePattern(ops, "k8s", "my-app-pr-*")
    ).rejects.toThrow("已取消");
    expect(await listClusterPatterns(ops, "k8s")).toEqual([]);
  });
  it("不再发送删除命名空间指令", async () => {
    mocks.db.app.count.mockResolvedValue(0);
    await expect(deleteNamespace(ops, "k8s", "my-app-pr-22")).rejects.toThrow(
      "不再删除"
    );
    expect(mocks.requestAgent).not.toHaveBeenCalled();
  });
});
