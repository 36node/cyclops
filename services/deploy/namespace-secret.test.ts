import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  online: true,
  usable: [{ environmentId: "k8s-stage", name: "u-admin" }],
  records: [] as {
    kind: string;
    name: string;
    updatedAt: Date;
    updatedBy: string;
  }[],
  apps: [] as { id: string; name: string; chartRef: string; values: string }[],
  requests: [] as Record<string, unknown>[],
  reply: null as null | (() => unknown),
}));

vi.mock("@repo/db", () => ({
  db: {
    namespaceSecret: {
      findMany: () => Promise.resolve(state.records),
      upsert: vi.fn(() => Promise.resolve()),
      deleteMany: vi.fn(() => Promise.resolve()),
    },
    app: { findMany: () => Promise.resolve(state.apps) },
  },
}));
vi.mock("./audit", () => ({ audit: vi.fn() }));
vi.mock("./environment", () => ({
  getEnvironmentOrThrow: (id: string) =>
    Promise.resolve({ id, publicKey: "pk", publicKeyFingerprint: "fp" }),
  isEnvironmentOnline: () => state.online,
}));
vi.mock("./namespace", async () => {
  const errors = await import("./errors");
  return {
    assertNamespaceAccess: (
      _viewer: unknown,
      environmentId: string,
      namespace: string
    ) => {
      const allowed = state.usable.some(
        (item) =>
          item.environmentId === environmentId && item.name === namespace
      );
      return allowed
        ? Promise.resolve()
        : Promise.reject(new errors.NamespaceForbiddenError());
    },
  };
});
vi.mock("./request", () => ({
  requestAgent: (_environmentId: string, command: Record<string, unknown>) => {
    state.requests.push(command);
    if (!state.reply) {
      return Promise.reject(new Error("timeout"));
    }
    return Promise.resolve({ output: JSON.stringify(state.reply()) });
  },
}));

import { NamespaceForbiddenError, SecretInvalidError } from "./errors";
import { getNamespaceSecrets, setSharedSecrets } from "./namespace-secret";

const viewer = { username: "admin", isAdmin: false };
const scope = { environmentId: "k8s-stage", namespace: "u-admin" };
const sealed = {
  v: 1,
  keyId: "fp",
  issuedAt: new Date().toISOString(),
  wrappedKey: "AAAA",
  iv: "AAAA",
  ciphertext: "AAAA",
};

beforeEach(() => {
  state.online = true;
  state.records = [];
  state.apps = [];
  state.requests = [];
  state.reply = () => ({ shared: [] });
});

describe("命名空间级 Secret", () => {
  it("不能用的命名空间：读和写都拒绝，指令不会发出去", async () => {
    const other = { environmentId: "k8s-stage", namespace: "u-someone" };
    await expect(getNamespaceSecrets(viewer, other)).rejects.toThrow(
      NamespaceForbiddenError
    );
    await expect(
      setSharedSecrets(viewer, other, [{ name: "A", sealed }])
    ).rejects.toThrow(SecretInvalidError);
    expect(state.requests).toEqual([]);
  });

  it("旧共享 Secret 写入拒绝，不发送 agent 指令", async () => {
    await expect(
      setSharedSecrets(viewer, scope, [{ name: "A", sealed }])
    ).rejects.toThrow("已取消");
    expect(state.requests).toEqual([]);
  });

  it("旧版 agent 返回的仓库信息不透传，共享 Secret 按 values 中的完整变量名匹配", async () => {
    state.apps = [
      {
        id: "app_aaaaaa",
        name: "web",
        chartRef: "oci://ghcr.io/org/charts/web",
        values: "env:\n  secretKey: SENTRY_DSN\n",
      },
      {
        id: "app_bbbbbb",
        name: "other",
        chartRef: "oci://ghcr.io.evil.example/org/charts/web",
        values: "env:\n  key: MY_SENTRY_DSN_OLD\n",
      },
    ];
    state.reply = () => ({
      shared: ["SENTRY_DSN"],
      registry: [{ host: "ghcr.io", username: "robot" }],
    });
    const view = await getNamespaceSecrets(viewer, scope);
    expect(view).not.toHaveProperty("registry");
    expect(view.shared[0]?.usedBy.map((app) => app.name)).toEqual(["web"]);
  });

  it("问不到集群时列出登记过的，状态是未知", async () => {
    state.reply = null;
    state.records = [
      {
        kind: "shared",
        name: "SMTP_PASSWORD",
        updatedAt: new Date(),
        updatedBy: "admin",
      },
    ];
    const view = await getNamespaceSecrets(viewer, scope);
    expect(view.shared).toMatchObject([{ name: "SMTP_PASSWORD", set: null }]);
  });
});
