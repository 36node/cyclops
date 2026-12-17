import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  /** 普通账号能用的命名空间 */
  usable: [] as { environmentId: string; name: string }[],
  apps: [] as { key: string; environmentId: string; namespace: string }[],
  deployments: [] as {
    id: string;
    appId: string;
    environmentId: string;
    profile: string;
  }[],
}));

vi.mock("@repo/db", () => ({
  db: {
    app: {
      findUnique: ({ where }: { where: { key: string } }) =>
        Promise.resolve(
          state.apps.find((app) => app.key === where.key) ?? null
        ),
    },
    deployment: {
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(
          state.deployments.find((item) => item.id === where.id) ?? null
        ),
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
vi.mock("./deployment", () => ({}));
vi.mock("./environment", () => ({}));
vi.mock("./request", () => ({}));
vi.mock("./audit", () => ({ audit: vi.fn() }));
vi.mock("./namespace", async () => {
  const errors = await import("./errors");
  return {
    listUsableNamespaces: () => Promise.resolve(state.usable),
    assertNamespaceAccess: (
      _viewer: unknown,
      environmentId: string,
      namespace: string
    ) =>
      state.usable.some(
        (item) =>
          item.environmentId === environmentId && item.name === namespace
      )
        ? Promise.resolve()
        : Promise.reject(new errors.NamespaceForbiddenError()),
  };
});

import { assertDeploymentAccess, assertTargetAccess } from "./app";
import { TargetForbiddenError } from "./errors";

const admin = { username: "ops", isAdmin: true };
const alice = { username: "alice", isAdmin: false };

const own = { key: "app-own111", environmentId: "k8s-a", namespace: "u-alice" };
const shared = { key: "app-shr222", environmentId: "k8s-a", namespace: "team" };
const foreign = {
  key: "app-bob333",
  environmentId: "k8s-a",
  namespace: "u-bob",
};

const ref = (app: { key: string; environmentId: string }) => ({
  appId: app.key,
  environmentId: app.environmentId,
  profile: "default",
});

beforeEach(() => {
  state.usable = [
    { environmentId: "k8s-a", name: "u-alice" },
    { environmentId: "k8s-a", name: "team" },
    { environmentId: "k8s-b", name: "u-alice" },
  ];
  state.apps = [own, shared, foreign];
  state.deployments = [
    { id: "d-own", ...ref(own), appId: own.key },
    { id: "d-bob", ...ref(foreign), appId: foreign.key },
  ];
});

describe("assertTargetAccess", () => {
  it("管理员能管理所有已登记的应用，不能再操作旧目标", async () => {
    await expect(
      assertTargetAccess(admin, ref(foreign))
    ).resolves.toBeUndefined();
    await expect(
      assertTargetAccess(admin, {
        appId: "sample-app",
        environmentId: "k8s-z",
        profile: "default",
      })
    ).rejects.toBeInstanceOf(TargetForbiddenError);
  });

  it("普通账号能碰个人命名空间和分给它的共享命名空间里的应用", async () => {
    await expect(assertTargetAccess(alice, ref(own))).resolves.toBeUndefined();
    await expect(
      assertTargetAccess(alice, ref(shared))
    ).resolves.toBeUndefined();
  });

  it("管理员也不能改用其他集群或旧 profile", async () => {
    await expect(
      assertTargetAccess(admin, { ...ref(own), environmentId: "k8s-b" })
    ).rejects.toBeInstanceOf(TargetForbiddenError);
    await expect(
      assertTargetAccess(admin, { ...ref(own), profile: "prod" })
    ).rejects.toBeInstanceOf(TargetForbiddenError);
  });

  it("别人命名空间里的应用被拒绝", async () => {
    const error = await assertTargetAccess(alice, ref(foreign)).catch(
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(TargetForbiddenError);
    expect(error).toMatchObject({ code: "TARGET_FORBIDDEN" });
  });

  it("没有应用记录的目标对普通账号一律拒绝", async () => {
    await expect(
      assertTargetAccess(alice, {
        appId: "sample-app",
        environmentId: "k8s-a",
        profile: "default",
      })
    ).rejects.toBeInstanceOf(TargetForbiddenError);
  });

  it("自己应用的 key 配上别的集群或别的 profile 被拒绝", async () => {
    await expect(
      assertTargetAccess(alice, { ...ref(own), environmentId: "k8s-b" })
    ).rejects.toBeInstanceOf(TargetForbiddenError);
    await expect(
      assertTargetAccess(alice, { ...ref(own), profile: "prod" })
    ).rejects.toBeInstanceOf(TargetForbiddenError);
  });
});

describe("assertDeploymentAccess", () => {
  it("按部署记录所属的应用检查", async () => {
    await expect(
      assertDeploymentAccess(alice, "d-own")
    ).resolves.toBeUndefined();
    await expect(assertDeploymentAccess(alice, "d-bob")).rejects.toBeInstanceOf(
      TargetForbiddenError
    );
    await expect(
      assertDeploymentAccess(alice, "missing")
    ).rejects.toBeInstanceOf(TargetForbiddenError);
  });

  it("管理员能看其他账号的应用部署记录，不能用旧页面操作读取未登记目标", async () => {
    await expect(
      assertDeploymentAccess(admin, "d-bob")
    ).resolves.toBeUndefined();
    state.deployments.push({ id: "old", ...ref(own), appId: "sample-app" });
    await expect(assertDeploymentAccess(admin, "old")).rejects.toBeInstanceOf(
      TargetForbiddenError
    );
  });
});
