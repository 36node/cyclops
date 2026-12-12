import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const order: string[] = [];
  return {
    order,
    located: { registered: true, prefix: "my-app-pr-" as string | null },
    app: null as Record<string, unknown> | null,
    status: "uninstalled",
    cleanup: vi.fn(),
    namespaceAccess: vi.fn(),
    dispatchRevision: vi.fn(),
    writeRevision: vi.fn(),
    others: 0,
    features: ["namespace-patterns"],
    db: {
      app: {
        findFirst: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        updateMany: vi.fn(),
      },
      deployment: { findFirst: vi.fn() },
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
  dispatchRevision: mocks.dispatchRevision,
  newAppId: () => "app_new001",
  appKey: (id: string) => id.replace("_", "-"),
  purgeApp: mocks.purgeApp,
  summarize: () => Promise.resolve([{ status: mocks.status }]),
  writeDraftRelease: vi.fn(),
  writeRevision: mocks.writeRevision,
}));
vi.mock("./app-cleanup", () => ({ startAppCleanup: mocks.cleanup }));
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
  resolveDeployNamespace: mocks.namespaceAccess,
  registerNamespace: mocks.registerNamespace,
  removeDerivedNamespace: mocks.removeDerivedNamespace,
}));

const { applyApp, removeApp } = await import("./apply");
const { NamespaceForbiddenError } = await import("./errors");

const actor = {
  viewer: { username: "ci", isAdmin: false },
  tokenId: "t1",
  tokenName: "pr",
  namespaces: ["k8s/my-app-pr-22"],
};
const locator = {
  cluster: "k8s",
  namespace: "my-app-pr-22",
  name: "my-app",
};
const existing = {
  id: "app_abc123",
  key: "app-abc123",
  name: "my-app",
  environmentId: "k8s",
  namespace: "my-app-pr-22",
  repository: "acme/previously-bound",
  release: "my-app",
  chartRef: "oci://registry.example.com/chart",
  values: "",
  ciValues: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.located = { registered: true, prefix: "my-app-pr-" };
  mocks.status = "uninstalled";
  mocks.cleanup.mockResolvedValue(false);
  mocks.features = ["namespace-patterns"];
  mocks.db.app.findFirst.mockImplementation(() => Promise.resolve(mocks.app));
  mocks.app = existing;
  mocks.namespaceAccess.mockImplementation(() =>
    Promise.resolve(mocks.located)
  );
  mocks.db.app.updateMany.mockResolvedValue({ count: 1 });
  mocks.db.deployment.findFirst.mockResolvedValue(null);
  mocks.writeRevision.mockResolvedValue({ version: "r1" });
  mocks.dispatchRevision.mockResolvedValue({ id: "dep-1" });
  mocks.db.app.count.mockImplementation(() => Promise.resolve(mocks.others));
  mocks.others = 0;
});

describe("按令牌和命名空间部署", () => {
  it("本地部署不用仓库名，保留既有应用和 Helm release", async () => {
    expect(
      await applyApp(actor, { ...locator, chartVersion: "1.0.0" })
    ).toMatchObject({
      status: "deployed",
      created: false,
      app: { id: existing.id },
    });
    expect(mocks.writeRevision).toHaveBeenCalledWith(existing, "1.0.0", {
      changes: [],
    });
    expect(mocks.db.userToken.update).toHaveBeenCalledWith({
      where: { id: actor.tokenId },
      data: { lastUsedFrom: null },
    });
  });

  it("仓库不同仍可部署，并记录这次调用的来源", async () => {
    await applyApp(actor, {
      ...locator,
      chartVersion: "1.0.0",
      repository: "acme/another-repo",
      source: { sha: "123abc" },
    });
    expect(mocks.writeRevision).toHaveBeenCalledWith(existing, "1.0.0", {
      source: { repository: "acme/another-repo", sha: "123abc" },
      changes: [],
    });
  });

  it("拒绝部署和删除到令牌范围外的命名空间", async () => {
    const outside = { ...locator, namespace: "other" };
    await expect(applyApp(actor, outside)).rejects.toThrow(
      NamespaceForbiddenError
    );
    await expect(removeApp(actor, outside)).rejects.toThrow(
      NamespaceForbiddenError
    );
    expect(mocks.db.app.findFirst).not.toHaveBeenCalled();
  });

  it("拒绝部署到账号无权访问的命名空间", async () => {
    mocks.namespaceAccess.mockRejectedValueOnce(new NamespaceForbiddenError());
    await expect(applyApp(actor, locator)).rejects.toThrow(
      NamespaceForbiddenError
    );
    expect(mocks.dispatchRevision).not.toHaveBeenCalled();
  });
});

describe("CI 删除应用", () => {
  it("保留旧 deleteNamespace 输入但不删除命名空间，清理未完成不删记录", async () => {
    const result = await removeApp(actor, {
      ...locator,
      deleteNamespace: true,
    });
    expect(result.status).toBe("uninstalling");
    expect(mocks.cleanup).toHaveBeenCalled();
    expect(mocks.removeDerivedNamespace).not.toHaveBeenCalled();
    expect(mocks.purgeApp).not.toHaveBeenCalled();
  });
  it("清理完成后删除记录", async () => {
    mocks.cleanup.mockResolvedValue(true);
    expect((await removeApp(actor, locator)).status).toBe("deleted");
    expect(mocks.purgeApp).toHaveBeenCalledWith(existing);
  });
  it("失败保留记录", async () => {
    mocks.cleanup.mockRejectedValue(new Error("offline"));
    await expect(removeApp(actor, locator)).rejects.toThrow("offline");
    expect(mocks.purgeApp).not.toHaveBeenCalled();
  });
  it("应用不存在也不补删命名空间", async () => {
    mocks.app = null;
    expect(
      (await removeApp(actor, { ...locator, deleteNamespace: true })).status
    ).toBe("not-found");
    expect(mocks.removeDerivedNamespace).not.toHaveBeenCalled();
  });
  it("管理员创建时记录真实账号而非令牌审计字符串", async () => {
    mocks.app = null;
    mocks.located = { registered: false, prefix: null };
    mocks.db.app.create.mockResolvedValue({ ...existing, values: "" });
    await applyApp(
      { ...actor, viewer: { username: "ci", isAdmin: true } },
      {
        ...locator,
        chartRef: "oci://registry.example.com/chart",
        chartVersion: "1.0.0",
        mode: "create-only",
      }
    );
    expect(mocks.registerNamespace).toHaveBeenCalledWith(
      expect.objectContaining({ operator: "ci", prefix: null })
    );
  });
});
