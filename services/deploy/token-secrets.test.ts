import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  usable: ["u-alice", "team-uat"],
  apps: [
    {
      key: "app_1",
      name: "web",
      environmentId: "k8s",
      namespace: "team-uat",
    },
  ],
  calls: [] as unknown[][],
}));

vi.mock("@repo/db", () => ({
  db: {
    app: {
      findFirst: ({ where }: { where: Record<string, string> }) =>
        Promise.resolve(
          state.apps.find(
            (app) =>
              app.environmentId === where.environmentId &&
              app.namespace === where.namespace &&
              app.name === where.name
          ) ?? null
        ),
    },
  },
}));
vi.mock("./app", () => ({ APP_PROFILE: "default" }));
vi.mock("./audit", () => ({ audit: vi.fn() }));
vi.mock("./namespace", async () => {
  const errors = await import("./errors");
  return {
    personalNamespace: (username: string) => `u-${username}`,
    assertNamespaceAccess: (
      _viewer: unknown,
      _cluster: string,
      namespace: string
    ) =>
      state.usable.includes(namespace)
        ? Promise.resolve()
        : Promise.reject(new errors.NamespaceForbiddenError()),
  };
});

vi.mock("./secrets", () => {
  const view = {
    environmentId: "k8s",
    online: true,
    publicKey: "pk",
    publicKeyFingerprint: "fp",
    target: { type: "helm", release: "web", namespace: "team-uat" },
    entries: [
      {
        name: "DB",
        declared: false,
        set: true,
        updatedAt: null,
        updatedBy: null,
      },
    ],
  };
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      state.calls.push([name, ...args]);
      return Promise.resolve(view);
    };
  return {
    getTargetSecrets: record("target.get"),
    setTargetSecrets: record("target.set"),
    deleteTargetSecrets: record("target.delete"),
  };
});
vi.mock("./namespace-secret", () => {
  const view = (scope: { environmentId: string; namespace: string }) => ({
    ...scope,
    online: true,
    publicKey: "pk",
    publicKeyFingerprint: "fp",
    registry: [],
    shared: [
      { name: "KEY", set: true, usedBy: [], updatedAt: null, updatedBy: null },
    ],
  });
  const shared =
    (name: string) =>
    (
      _viewer: unknown,
      scope: Parameters<typeof view>[0],
      ...rest: unknown[]
    ) => {
      state.calls.push([name, scope, ...rest]);
      return Promise.resolve(view(scope));
    };
  return {
    getNamespaceSecrets: shared("shared.get"),
    setSharedSecrets: shared("shared.set"),
    deleteSharedSecret: shared("shared.delete"),
  };
});

import { AppNotFoundError, NamespaceForbiddenError } from "./errors";
import {
  deleteSecretsWithToken,
  getSecretsWithToken,
  setSecretsWithToken,
} from "./token-secrets";

const actor = (namespaces: string[] = []) => ({
  viewer: { username: "alice", isAdmin: false },
  tokenId: "t1",
  tokenName: "ci",
  namespaces,
});
const ref = { appId: "app_1", environmentId: "k8s", profile: "default" };

beforeEach(() => {
  state.calls = [];
});

describe("用个人令牌管理 Secret", () => {
  it("应用的 Secret：按名称找到应用，返回加密上下文", async () => {
    const view = await getSecretsWithToken(actor(), {
      cluster: "k8s",
      namespace: "team-uat",
      app: "web",
    });
    expect(state.calls).toEqual([["target.get", ref]]);
    expect(view).toMatchObject({
      cluster: "k8s",
      namespace: "team-uat",
      app: "web",
      publicKey: "pk",
      seal: {
        envId: "k8s",
        appId: "app_1",
        namespace: "team-uat",
        release: "web",
      },
      entries: [{ name: "DB", set: true }],
    });
  });

  it("写入和删除的操作人是「账号（令牌名）」", async () => {
    const locator = { cluster: "k8s", namespace: "team-uat", app: "web" };
    await setSecretsWithToken(actor(), locator, ["items"]);
    await deleteSecretsWithToken(actor(), locator, ["DB"]);
    await deleteSecretsWithToken(actor(), locator, [], true);
    expect(state.calls).toEqual([
      ["target.set", ref, ["items"], "alice（ci）"],
      ["target.delete", ref, ["DB"], "alice（ci）"],
      ["target.delete", ref, "all", "alice（ci）"],
    ]);
  });

  it("令牌范围之外的命名空间：拒绝，哪怕账号能用", async () => {
    await expect(
      getSecretsWithToken(actor(["k8s/u-alice"]), {
        cluster: "k8s",
        namespace: "team-uat",
        app: "web",
      })
    ).rejects.toThrow(NamespaceForbiddenError);
    await expect(
      setSecretsWithToken(
        actor(["k8s/u-alice"]),
        { cluster: "k8s", namespace: "team-uat", app: "web" },
        []
      )
    ).rejects.toThrow(NamespaceForbiddenError);
    expect(state.calls).toEqual([]);
  });

  it("账号不能用的命名空间：拒绝，不去找应用", async () => {
    await expect(
      setSecretsWithToken(
        actor(),
        { cluster: "k8s", namespace: "someone-else", app: "web" },
        []
      )
    ).rejects.toThrow(NamespaceForbiddenError);
    expect(state.calls).toEqual([]);
  });

  it("应用不存在时报错，不创建", async () => {
    await expect(
      getSecretsWithToken(actor(), {
        cluster: "k8s",
        namespace: "team-uat",
        app: "nope",
      })
    ).rejects.toThrow(AppNotFoundError);
  });

  it("共享和模板 Secrets 都不再接受", async () => {
    await expect(
      getSecretsWithToken(actor(), { cluster: "k8s" })
    ).rejects.toThrow("--app");
    await expect(
      setSecretsWithToken(actor(), { cluster: "k8s", namespace: "pr-*" }, [])
    ).rejects.toThrow();
    expect(state.calls).toEqual([]);
  });
});
