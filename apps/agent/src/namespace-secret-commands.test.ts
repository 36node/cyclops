import {
  generateSecretKeyPair,
  importSecretPrivateKey,
  namespaceTarget,
  openSecret,
  PROTOCOL_VERSION,
  patternName,
  type Result,
  registryCredentialContext,
  sealSecret,
  sharedSecretContext,
  templateTarget,
} from "@repo/agent-protocol";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { type CommandHandlerDeps, createCommandHandler } from "./agent";
import type { Executor } from "./executors/types";
import { createMemoryStore } from "./store";

const VALUE = "s3cr3t-value-do-not-leak";
const ENV = "local-k8s";
const NAMESPACE = "u-admin";
const HOST = "registry.example.com:5000";
const LISTING = {
  shared: ["SENTRY_DSN"],
  registry: [{ host: HOST, username: "robot" }],
};

let publicKey: string;
let privateKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateSecretKeyPair();
  publicKey = pair.publicKey;
  privateKey = await importSecretPrivateKey(pair.privateKey);
}, 60_000);

function setup() {
  const setSharedSecrets = vi.fn<Executor["setSharedSecrets"]>(() =>
    Promise.resolve()
  );
  const setRegistryCredential = vi.fn<Executor["setRegistryCredential"]>(() =>
    Promise.resolve()
  );
  const status = vi.fn();
  const deleteNamespace = vi.fn<Executor["deleteNamespace"]>(() =>
    Promise.resolve()
  );
  const executor = {
    type: "helm",
    setSharedSecrets,
    deleteSharedSecrets: vi.fn(() => Promise.resolve()),
    setRegistryCredential,
    deleteRegistryCredential: vi.fn(() => Promise.resolve()),
    deleteNamespace,
    namespaceSecrets: vi.fn(() => Promise.resolve(LISTING)),
    status,
  } as unknown as Executor;
  const published: string[] = [];
  const deps: CommandHandlerDeps = {
    envId: ENV,
    executor,
    store: createMemoryStore(),
    publish: (_topic, payload) => {
      published.push(payload);
      return Promise.resolve();
    },
    openSecret: (ctx, sealed) => openSecret(privateKey, ctx, sealed),
    protectedNamespaces: ["kube-system"],
  };
  const handle = createCommandHandler(deps);
  const results = () =>
    published
      .map((payload) => JSON.parse(payload) as Partial<Result>)
      .filter((message) => message.status !== undefined);
  return {
    handle,
    deleteNamespace,
    setSharedSecrets,
    setRegistryCredential,
    status,
    published,
    results,
  };
}

let counter = 0;
function command(body: Record<string, unknown>, namespace = NAMESPACE): string {
  counter += 1;
  const now = Date.now();
  return JSON.stringify({
    protocol: PROTOCOL_VERSION,
    requestId: `req_nssec_${String(counter).padStart(4, "0")}`,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    target: namespaceTarget(namespace),
    ...body,
  });
}

describe("namespace secret commands", () => {
  it("解开共享 Secret 交给执行器，结果里是名字，哪里都没有值", async () => {
    const { handle, setSharedSecrets, status, published, results } = setup();
    const sealed = await sealSecret(
      publicKey,
      sharedSecretContext(ENV, NAMESPACE, "SENTRY_DSN"),
      VALUE
    );
    await handle(
      command({ action: "shared.set", items: [{ name: "SENTRY_DSN", sealed }] })
    );

    expect(setSharedSecrets.mock.calls[0]?.slice(0, 2)).toEqual([
      { namespace: NAMESPACE },
      { SENTRY_DSN: VALUE },
    ]);
    const [result] = results();
    expect(result?.status).toBe("succeeded");
    expect(JSON.parse(result?.output ?? "")).toEqual(LISTING);
    // 这类指令不针对某个应用，不查目标状态
    expect(status).not.toHaveBeenCalled();
    expect(published.join("\n")).not.toContain(VALUE);
  });

  it("拒绝给别的命名空间、别的变量名加密的密文", async () => {
    const { handle, setSharedSecrets, results } = setup();
    const sealed = await sealSecret(
      publicKey,
      sharedSecretContext(ENV, "u-other", "SENTRY_DSN"),
      VALUE
    );
    await handle(
      command({ action: "shared.set", items: [{ name: "SENTRY_DSN", sealed }] })
    );
    const renamed = await sealSecret(
      publicKey,
      sharedSecretContext(ENV, NAMESPACE, "SENTRY_DSN"),
      VALUE
    );
    await handle(
      command({
        action: "shared.set",
        items: [{ name: "RENAMED", sealed: renamed }],
      })
    );
    expect(setSharedSecrets).not.toHaveBeenCalled();
    expect(results().map((result) => result.status)).toEqual([
      "failed",
      "failed",
    ]);
  });

  it("给应用加密的密文不能当共享 Secret 用", async () => {
    const { handle, setSharedSecrets, results } = setup();
    const sealed = await sealSecret(
      publicKey,
      {
        envId: ENV,
        appId: "app-abc123",
        namespace: NAMESPACE,
        release: "demo-abc123",
        name: "SENTRY_DSN",
      },
      VALUE
    );
    await handle(
      command({ action: "shared.set", items: [{ name: "SENTRY_DSN", sealed }] })
    );
    expect(setSharedSecrets).not.toHaveBeenCalled();
    expect(results()[0]?.status).toBe("failed");
  });

  it("仓库凭证：解开密码，连同地址和用户名交给执行器", async () => {
    const { handle, setRegistryCredential, published, results } = setup();
    const sealed = await sealSecret(
      publicKey,
      registryCredentialContext(ENV, NAMESPACE, HOST),
      VALUE
    );
    await handle(
      command({ action: "registry.set", host: HOST, username: "robot", sealed })
    );
    expect(setRegistryCredential.mock.calls[0]?.slice(0, 2)).toEqual([
      { namespace: NAMESPACE },
      { host: HOST, username: "robot", password: VALUE },
    ]);
    expect(results()[0]?.status).toBe("succeeded");
    expect(published.join("\n")).not.toContain(VALUE);
  });

  it("给别的仓库加密的密码不能挪到这个仓库", async () => {
    const { handle, setRegistryCredential, results } = setup();
    const sealed = await sealSecret(
      publicKey,
      registryCredentialContext(ENV, NAMESPACE, "ghcr.io"),
      VALUE
    );
    await handle(
      command({ action: "registry.set", host: HOST, username: "robot", sealed })
    );
    expect(setRegistryCredential).not.toHaveBeenCalled();
    expect(results()[0]?.status).toBe("failed");
  });

  it("仓库地址不合法、受保护的命名空间都拒绝", async () => {
    const { handle, setRegistryCredential, setSharedSecrets, results } =
      setup();
    const sealed = await sealSecret(
      publicKey,
      registryCredentialContext(ENV, NAMESPACE, HOST),
      VALUE
    );
    await handle(
      command({
        action: "registry.set",
        host: "https://registry.example.com/path",
        username: "robot",
        sealed,
      })
    );
    const protectedSealed = await sealSecret(
      publicKey,
      sharedSecretContext(ENV, "kube-system", "X"),
      VALUE
    );
    await handle(
      command(
        {
          action: "shared.set",
          items: [{ name: "X", sealed: protectedSealed }],
        },
        "kube-system"
      )
    );
    expect(setRegistryCredential).not.toHaveBeenCalled();
    expect(setSharedSecrets).not.toHaveBeenCalled();
    expect(results().every((result) => result.rejected)).toBe(true);
  });

  describe("模式的模板（ADR-0011）", () => {
    const PREFIX = "my-app-pr-";
    const templateCommand = (body: Record<string, unknown>) => {
      const parsed = JSON.parse(command(body)) as Record<string, unknown>;
      return JSON.stringify({
        ...parsed,
        target: templateTarget(),
        template: PREFIX,
      });
    };

    it("按「前缀*」解开，交给执行器的是模板作用域", async () => {
      const { handle, setSharedSecrets, results } = setup();
      const sealed = await sealSecret(
        publicKey,
        sharedSecretContext(ENV, patternName(PREFIX), "DB_PASSWORD"),
        VALUE
      );
      await handle(
        templateCommand({
          action: "shared.set",
          items: [{ name: "DB_PASSWORD", sealed }],
        })
      );
      expect(setSharedSecrets.mock.calls[0]?.slice(0, 2)).toEqual([
        { template: PREFIX },
        { DB_PASSWORD: VALUE },
      ]);
      expect(results()[0]?.status).toBe("succeeded");
    });

    it("给具体命名空间加密的密文不能当模板用，反过来也不行", async () => {
      const { handle, setSharedSecrets, setRegistryCredential, results } =
        setup();
      const forNamespace = await sealSecret(
        publicKey,
        sharedSecretContext(ENV, `${PREFIX}22`, "DB_PASSWORD"),
        VALUE
      );
      await handle(
        templateCommand({
          action: "shared.set",
          items: [{ name: "DB_PASSWORD", sealed: forNamespace }],
        })
      );
      const forTemplate = await sealSecret(
        publicKey,
        registryCredentialContext(ENV, patternName(PREFIX), HOST),
        VALUE
      );
      await handle(
        command(
          {
            action: "registry.set",
            host: HOST,
            username: "robot",
            sealed: forTemplate,
          },
          `${PREFIX}22`
        )
      );
      expect(setSharedSecrets).not.toHaveBeenCalled();
      expect(setRegistryCredential).not.toHaveBeenCalled();
      expect(results().map((result) => result.status)).toEqual([
        "failed",
        "failed",
      ]);
    });

    it("模板指令的 target 不是占位命名空间时拒绝", async () => {
      const { handle, setSharedSecrets, results } = setup();
      await handle(
        command({ action: "shared.delete", names: ["A"], template: PREFIX })
      );
      expect(setSharedSecrets).not.toHaveBeenCalled();
      expect(results()[0]?.rejected).toBe(true);
    });
  });

  describe("删除命名空间", () => {
    it("交给执行器，不查目标状态", async () => {
      const { handle, deleteNamespace, status, results } = setup();
      await handle(command({ action: "namespace.delete" }, "my-app-pr-22"));
      expect(deleteNamespace.mock.calls[0]?.[0]).toBe("my-app-pr-22");
      expect(status).not.toHaveBeenCalled();
      expect(results()[0]?.status).toBe("succeeded");
    });

    it("受保护的命名空间拒绝", async () => {
      const { handle, deleteNamespace, results } = setup();
      await handle(command({ action: "namespace.delete" }, "kube-system"));
      expect(deleteNamespace).not.toHaveBeenCalled();
      expect(results()[0]?.rejected).toBe(true);
    });
  });
});
