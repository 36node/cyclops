import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const order: string[] = [];
  return {
    order,
    located: { registered: true, prefix: "my-app-pr-" as string | null },
    app: null as Record<string, unknown> | null,
    status: "uninstalled",
    others: 0,
    features: ["namespace-patterns"],
    db: {
      app: {
        findFirst: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
      },
      userToken: { update: vi.fn() },
    },
    removeDerivedNamespace: vi.fn(() => {
      order.push("remove-namespace");
      return Promise.resolve();
    }),
    registerNamespace: vi.fn(() => {
      order.push("register");
      return Promise.resolve();
    }),
    purgeApp: vi.fn(() => {
      order.push("purge");
      return Promise.resolve();
    }),
    createDeployment: vi.fn(() => Promise.resolve({ id: "dep-1" })),
  };
});

vi.mock("@repo/db", () => ({
  db: mocks.db,
  DeploymentAction: { DEPLOY: "DEPLOY", UNINSTALL: "UNINSTALL" },
  DeploymentStatus: { SUCCEEDED: "SUCCEEDED" },
}));
vi.mock("./app", () => ({
  // biome-ignore lint/performance/useTopLevelRegex: vi.mock 的工厂会被提到文件顶部，引用不到模块里的常量
  CHART_VERSION_PATTERN: /^[\w.+-]{1,128}$/,
  MAX_NAME_LENGTH: 53,
  assertNameAvailable: vi.fn(),
  assertNoPendingDeployment: vi.fn(),
  dispatchRevision: vi.fn(),
  newAppId: () => "app_new001",
  appKey: (id: string) => id.replace("_", "-"),
  purgeApp: mocks.purgeApp,
  summarize: () => Promise.resolve([{ status: mocks.status }]),
  writeDraftRelease: vi.fn(),
  writeRevision: vi.fn(),
}));
vi.mock("./audit", () => ({ audit: vi.fn() }));
vi.mock("./deployment", () => ({ createDeployment: mocks.createDeployment }));
vi.mock("./environment", async () => {
  const errors = await import("./errors");
  return {
    getEnvironmentOrThrow: () =>
      Promise.resolve({ id: "k8s", agentFeatures: mocks.features }),
    assertNamespacePatternSupport: (environment: {
      agentFeatures: string[];
    }) => {
      if (!environment.agentFeatures.includes("namespace-patterns")) {
        throw new errors.AgentOutdatedError();
      }
    },
  };
});
vi.mock("./namespace", () => ({
  assertNamespaceAccess: vi.fn(),
  personalNamespace: (username: string) => `u-${username}`,
  resolveDeployNamespace: () => Promise.resolve(mocks.located),
  registerNamespace: mocks.registerNamespace,
  removeDerivedNamespace: mocks.removeDerivedNamespace,
}));

const { applyApp, removeApp } = await import("./apply");
const { AgentOutdatedError, AppInvalidError } = await import("./errors");

const actor = {
  viewer: { username: "ci", isAdmin: false },
  tokenId: "t1",
  tokenName: "pr",
  namespaces: ["k8s/my-app-pr-*"],
};
const locator = {
  cluster: "k8s",
  namespace: "my-app-pr-22",
  name: "my-app",
  repository: "acme/my-app",
};
const existing = {
  id: "app_abc123",
  key: "app-abc123",
  name: "my-app",
  environmentId: "k8s",
  namespace: "my-app-pr-22",
  repository: "acme/my-app",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.located = { registered: true, prefix: "my-app-pr-" };
  mocks.status = "uninstalled";
  mocks.features = ["namespace-patterns"];
  mocks.db.app.findFirst.mockImplementation(() => Promise.resolve(mocks.app));
  mocks.app = existing;
  mocks.db.app.count.mockImplementation(() => Promise.resolve(mocks.others));
  mocks.others = 0;
});

describe("删除应用时删命名空间", () => {
  it("派生的、最后一个应用：先删命名空间，再删应用记录", async () => {
    const result = await removeApp(actor, {
      ...locator,
      deleteNamespace: true,
    });
    expect(result).toEqual({
      status: "deleted",
      deploymentId: null,
      namespace: "deleted",
    });
    expect(mocks.order).toEqual(["remove-namespace", "purge"]);
    // 数别的应用时排除自己
    expect(mocks.db.app.count).toHaveBeenCalledWith({
      where: {
        environmentId: "k8s",
        namespace: "my-app-pr-22",
        id: { not: "app_abc123" },
      },
    });
  });

  it("不带参数时命名空间不动", async () => {
    const result = await removeApp(actor, locator);
    expect(result.namespace).toBeNull();
    expect(mocks.removeDerivedNamespace).not.toHaveBeenCalled();
  });

  it("还有别的应用、或者不是派生的：只删应用，命名空间保留", async () => {
    mocks.others = 1;
    expect(
      (await removeApp(actor, { ...locator, deleteNamespace: true })).namespace
    ).toBe("kept");
    mocks.others = 0;
    mocks.located = { registered: true, prefix: null };
    expect(
      (await removeApp(actor, { ...locator, deleteNamespace: true })).namespace
    ).toBe("kept");
    expect(mocks.removeDerivedNamespace).not.toHaveBeenCalled();
    expect(mocks.purgeApp).toHaveBeenCalledTimes(2);
  });

  it("agent 删命名空间失败：应用记录也不删，CI 重跑能接着来", async () => {
    mocks.removeDerivedNamespace.mockRejectedValueOnce(new Error("offline"));
    await expect(
      removeApp(actor, { ...locator, deleteNamespace: true })
    ).rejects.toThrow("offline");
    expect(mocks.purgeApp).not.toHaveBeenCalled();
  });

  it("应用已经不在：补删上一次没删成的命名空间", async () => {
    mocks.app = null;
    mocks.located = { registered: false, prefix: "my-app-pr-" };
    const result = await removeApp(actor, {
      ...locator,
      deleteNamespace: true,
    });
    expect(result).toEqual({
      status: "not-found",
      deploymentId: null,
      namespace: "deleted",
    });
    expect(mocks.db.app.count).toHaveBeenCalledWith({
      where: { environmentId: "k8s", namespace: "my-app-pr-22" },
    });
  });

  it("还装着：先卸载，这一次不删命名空间", async () => {
    mocks.status = "running";
    const result = await removeApp(actor, {
      ...locator,
      deleteNamespace: true,
    });
    expect(result).toEqual({
      status: "uninstalling",
      deploymentId: "dep-1",
      namespace: null,
    });
    expect(mocks.removeDerivedNamespace).not.toHaveBeenCalled();
  });
});

describe("第一次部署到还没登记的命名空间", () => {
  it("创建应用时登记命名空间", async () => {
    mocks.app = null;
    mocks.located = { registered: false, prefix: "my-app-pr-" };
    mocks.db.app.create.mockImplementation(({ data }) =>
      Promise.resolve({ ...data })
    );
    await applyApp(actor, {
      ...locator,
      chartRef: "oci://registry.example.com/charts/my-app",
      mode: "create-only",
    });
    expect(mocks.order).toEqual(["register"]);
    expect(mocks.registerNamespace).toHaveBeenCalledWith({
      environmentId: "k8s",
      namespace: "my-app-pr-22",
      prefix: "my-app-pr-",
      operator: "ci（pr）",
    });
  });

  it("管理员的令牌部署到新的命名空间：也在创建应用时登记，不带模式", async () => {
    mocks.app = null;
    mocks.located = { registered: false, prefix: null };
    mocks.db.app.create.mockImplementation(({ data }) =>
      Promise.resolve({ ...data })
    );
    await applyApp(
      {
        ...actor,
        viewer: { username: "ops", isAdmin: true },
        tokenName: "github-ci",
        namespaces: [],
      },
      {
        ...locator,
        namespace: "cyclops-uat",
        chartRef: "oci://registry.example.com/charts/my-app",
        mode: "create-only",
      }
    );
    expect(mocks.registerNamespace).toHaveBeenCalledWith({
      environmentId: "k8s",
      namespace: "cyclops-uat",
      prefix: null,
      operator: "ops（github-ci）",
    });
  });

  it("创建不成（没给 chart）时不登记", async () => {
    mocks.app = null;
    mocks.located = { registered: false, prefix: "my-app-pr-" };
    await expect(applyApp(actor, locator)).rejects.toBeInstanceOf(
      AppInvalidError
    );
    expect(mocks.registerNamespace).not.toHaveBeenCalled();
  });

  it("agent 太旧：拒绝，不登记", async () => {
    mocks.app = null;
    mocks.features = [];
    mocks.located = { registered: false, prefix: "my-app-pr-" };
    await expect(
      applyApp(actor, {
        ...locator,
        chartRef: "oci://registry.example.com/charts/my-app",
      })
    ).rejects.toBeInstanceOf(AgentOutdatedError);
    expect(mocks.registerNamespace).not.toHaveBeenCalled();
  });

  it("令牌范围不含这个命名空间：拒绝", async () => {
    await expect(
      applyApp(
        { ...actor, namespaces: ["k8s/my-app-uat"] },
        { ...locator, chartRef: "oci://registry.example.com/charts/my-app" }
      )
    ).rejects.toThrow("不能用");
  });
});
