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
  createNamespace,
  deleteNamespace,
  listClusterPatterns,
  registerNamespace,
  resolveDeployNamespace,
  setNamespaceAccount,
} = await import("./namespace");
const { AgentOutdatedError, NamespaceForbiddenError, NamespaceInvalidError } =
  await import("./errors");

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

describe("部署时的命名空间", () => {
  it("没登记、落在账号能用的模式里：放行，但不登记", async () => {
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-"),
    ]);
    expect(await resolveDeployNamespace(ci, "k8s", "my-app-pr-22")).toEqual({
      registered: false,
      prefix: "my-app-pr-",
    });
    expect(mocks.db.clusterNamespace.createMany).not.toHaveBeenCalled();
  });

  it("模式里没有这个账号、或者不匹配：拒绝", async () => {
    await expect(
      resolveDeployNamespace(ci, "k8s", "my-app-pr-22")
    ).rejects.toBeInstanceOf(NamespaceForbiddenError);
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-", ["someone-else"]),
    ]);
    await expect(
      resolveDeployNamespace(ci, "k8s", "my-app-pr-22")
    ).rejects.toBeInstanceOf(NamespaceForbiddenError);
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-"),
    ]);
    await expect(
      resolveDeployNamespace(ci, "k8s", "my-app-uat")
    ).rejects.toBeInstanceOf(NamespaceForbiddenError);
  });

  it("已登记的派生命名空间：按模式的账号判断，带回前缀", async () => {
    const row = {
      environmentId: "k8s",
      name: "my-app-pr-22",
      accounts: [],
      pattern: "my-app-pr-",
    };
    mocks.db.clusterNamespace.findUnique.mockResolvedValue(row);
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-"),
    ]);
    mocks.db.clusterNamespace.findMany.mockResolvedValue([row]);
    expect(await resolveDeployNamespace(ci, "k8s", "my-app-pr-22")).toEqual({
      registered: true,
      prefix: "my-app-pr-",
    });
  });

  it("管理员部署到没登记的命名空间：放行，但不登记", async () => {
    expect(await resolveDeployNamespace(ops, "k8s", "cyclops-uat")).toEqual({
      registered: false,
      prefix: null,
    });
    expect(mocks.db.clusterNamespace.createMany).not.toHaveBeenCalled();
  });

  it("管理员部署到落在模式里的命名空间：按派生的算，不管模式里有没有管理员", async () => {
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-", ["ci"]),
    ]);
    expect(await resolveDeployNamespace(ops, "k8s", "my-app-pr-9")).toEqual({
      registered: false,
      prefix: "my-app-pr-",
    });
  });

  it("管理员也不能顺手登记 u- 开头的和模板的占位名", async () => {
    for (const name of ["u-alice", "cyclops-template"]) {
      await expect(
        resolveDeployNamespace(ops, "k8s", name)
      ).rejects.toBeInstanceOf(NamespaceInvalidError);
    }
  });

  it("登记管理员部署到的新命名空间：不查上限，不带模式", async () => {
    await registerNamespace({
      environmentId: "k8s",
      namespace: "cyclops-uat",
      prefix: null,
      operator: "ops（github-ci）",
    });
    expect(mocks.db.clusterNamespace.count).not.toHaveBeenCalled();
    expect(mocks.db.clusterNamespace.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          name: "cyclops-uat",
          pattern: null,
          accounts: [],
        }),
      ],
      skipDuplicates: true,
    });
  });

  it("登记派生的命名空间：记下前缀；到上限拒绝", async () => {
    mocks.db.clusterNamespace.count.mockResolvedValue(3);
    await registerNamespace({
      environmentId: "k8s",
      namespace: "my-app-pr-22",
      prefix: "my-app-pr-",
      operator: "ci（token）",
    });
    expect(mocks.db.clusterNamespace.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          name: "my-app-pr-22",
          pattern: "my-app-pr-",
          accounts: [],
        }),
      ],
      skipDuplicates: true,
    });

    mocks.db.clusterNamespace.createMany.mockClear();
    mocks.db.clusterNamespace.count.mockResolvedValue(30);
    await expect(
      registerNamespace({
        environmentId: "k8s",
        namespace: "my-app-pr-23",
        prefix: "my-app-pr-",
        operator: "ci",
      })
    ).rejects.toThrow("上限 30");
    expect(mocks.db.clusterNamespace.createMany).not.toHaveBeenCalled();
  });
});

describe("管理员登记模式", () => {
  it("写法不对、u- 开头、和已有模式重叠都拒绝", async () => {
    for (const bad of ["my-app-pr", "my-app-pr*", "u-x-*", "*", "My-App-*"]) {
      await expect(
        createNamespacePattern(ops, "k8s", bad)
      ).rejects.toBeInstanceOf(NamespaceInvalidError);
    }
    mocks.db.namespacePattern.findMany.mockResolvedValue([pattern("my-app-")]);
    await expect(
      createNamespacePattern(ops, "k8s", "my-app-pr-*")
    ).rejects.toThrow("重叠");
    expect(mocks.db.namespacePattern.create).not.toHaveBeenCalled();
  });

  it("普通账号不能登记", async () => {
    await expect(
      createNamespacePattern(ci, "k8s", "my-app-pr-*")
    ).rejects.toBeInstanceOf(NamespaceForbiddenError);
  });

  it("登记成功：存前缀", async () => {
    await createNamespacePattern(ops, "k8s", "my-app-pr-*");
    expect(mocks.db.namespacePattern.create).toHaveBeenCalledWith({
      data: {
        environmentId: "k8s",
        prefix: "my-app-pr-",
        accounts: [],
        createdBy: "ops",
      },
    });
  });

  it("列出模式：带上派生命名空间数和模板数", async () => {
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-", ["ci"]),
      pattern("other-pr-", []),
    ]);
    mocks.db.clusterNamespace.groupBy.mockResolvedValue([
      { pattern: "my-app-pr-", _count: { _all: 2 } },
    ]);
    mocks.db.namespaceSecret.groupBy.mockResolvedValue([
      { namespace: "other-pr-*", _count: { _all: 3 } },
    ]);
    expect(await listClusterPatterns(ops, "k8s")).toEqual([
      {
        prefix: "my-app-pr-",
        pattern: "my-app-pr-*",
        accounts: ["ci"],
        namespaces: 2,
        templates: 0,
      },
      {
        prefix: "other-pr-",
        pattern: "other-pr-*",
        accounts: [],
        namespaces: 0,
        templates: 3,
      },
    ]);
  });

  it("新建的命名空间不能落在模式里，也不能用模板的占位名和 u- 前缀", async () => {
    mocks.db.namespacePattern.findMany.mockResolvedValue([
      pattern("my-app-pr-"),
    ]);
    await expect(createNamespace(ops, "k8s", "my-app-pr-1")).rejects.toThrow(
      "自动登记"
    );
    await expect(
      createNamespace(ops, "k8s", "cyclops-template")
    ).rejects.toBeInstanceOf(NamespaceInvalidError);
    await expect(createNamespace(ops, "k8s", "u-bob")).rejects.toBeInstanceOf(
      NamespaceInvalidError
    );
  });

  it("账号默认的 u-<账号> 也能加别的账号", async () => {
    mocks.db.clusterNamespace.findUnique.mockResolvedValue({
      environmentId: "k8s",
      name: "u-alice",
      accounts: ["alice"],
      pattern: null,
    });
    await setNamespaceAccount(ops, {
      environmentId: "k8s",
      name: "u-alice",
      account: "bob",
      allowed: true,
    });
    expect(mocks.db.clusterNamespace.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { accounts: ["alice", "bob"] } })
    );
  });

  it("派生命名空间的账号不能单独改", async () => {
    mocks.db.clusterNamespace.findUnique.mockResolvedValue({
      accounts: [],
      pattern: "my-app-pr-",
    });
    await expect(
      setNamespaceAccount(ops, {
        environmentId: "k8s",
        name: "my-app-pr-1",
        account: "x",
        allowed: true,
      })
    ).rejects.toThrow("跟着模式走");
  });
});

describe("删除派生的命名空间", () => {
  it("先让 agent 删，成功后再删登记", async () => {
    mocks.db.app.count.mockResolvedValue(0);
    mocks.db.clusterNamespace.findUnique.mockResolvedValue({
      pattern: "my-app-pr-",
    });
    await deleteNamespace(ops, "k8s", "my-app-pr-22");
    expect(mocks.requestAgent).toHaveBeenCalledWith(
      "k8s",
      expect.objectContaining({ action: "namespace.delete" }),
      expect.anything()
    );
    expect(mocks.order).toEqual([
      "agent",
      "delete-secret-records",
      "delete-registration",
    ]);
  });

  it("agent 失败时登记不动", async () => {
    mocks.db.app.count.mockResolvedValue(0);
    mocks.db.clusterNamespace.findUnique.mockResolvedValue({
      pattern: "my-app-pr-",
    });
    mocks.requestAgent.mockRejectedValueOnce(new Error("还有 release"));
    await expect(deleteNamespace(ops, "k8s", "my-app-pr-22")).rejects.toThrow(
      "还有 release"
    );
    expect(mocks.db.clusterNamespace.deleteMany).not.toHaveBeenCalled();
  });

  it("agent 太旧时不下发", async () => {
    mocks.environment.agentFeatures = [];
    mocks.db.app.count.mockResolvedValue(0);
    mocks.db.clusterNamespace.findUnique.mockResolvedValue({
      pattern: "my-app-pr-",
    });
    await expect(
      deleteNamespace(ops, "k8s", "my-app-pr-22")
    ).rejects.toBeInstanceOf(AgentOutdatedError);
    expect(mocks.requestAgent).not.toHaveBeenCalled();
  });

  it("不是派生的命名空间只删登记，不碰集群", async () => {
    mocks.db.app.count.mockResolvedValue(0);
    mocks.db.clusterNamespace.findUnique.mockResolvedValue({ pattern: null });
    await deleteNamespace(ops, "k8s", "my-app-uat");
    expect(mocks.requestAgent).not.toHaveBeenCalled();
    expect(mocks.db.clusterNamespace.deleteMany).toHaveBeenCalled();
  });
});
