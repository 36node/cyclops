import {
  generateSecretKeyPair,
  importSecretPrivateKey,
  namespaceTarget,
  openSecret,
  PROTOCOL_VERSION,
  type Result,
  sealSecret,
  sharedSecretContext,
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

describe("retired namespace commands", () => {
  it("拒绝旧共享、凭证写入和删除命名空间，不执行副作用", async () => {
    const {
      handle,
      setSharedSecrets,
      setRegistryCredential,
      deleteNamespace,
      results,
    } = setup();
    const sealed = await sealSecret(
      publicKey,
      sharedSecretContext(ENV, NAMESPACE, "KEY"),
      VALUE
    );
    for (const body of [
      { action: "shared.set", items: [{ name: "KEY", sealed }] },
      { action: "registry.set", host: HOST, username: "robot", sealed },
      { action: "namespace.delete" },
    ]) {
      await handle(command(body));
    }
    expect(results()).toHaveLength(3);
    expect(results().every((result) => result.rejected)).toBe(true);
    expect(setSharedSecrets).not.toHaveBeenCalled();
    expect(setRegistryCredential).not.toHaveBeenCalled();
    expect(deleteNamespace).not.toHaveBeenCalled();
  });
});
