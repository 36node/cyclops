import {
  generateSecretKeyPair,
  importSecretPrivateKey,
  openSecret,
  PROTOCOL_VERSION,
  type Result,
  type SecretContext,
  sealSecret,
} from "@repo/agent-protocol";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { type CommandHandlerDeps, createCommandHandler } from "./agent";
import type { Executor } from "./executors/types";
import { createMemoryStore } from "./store";

const VALUE = "s3cr3t-value-do-not-leak";
const target = { type: "helm", release: "demo-uat", namespace: "demo-uat" };
const context: SecretContext = {
  envId: "local-k8s",
  appId: "demo",
  namespace: "demo-uat",
  release: "demo-uat",
  name: "API_KEY",
};

let publicKey: string;
let privateKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateSecretKeyPair();
  publicKey = pair.publicKey;
  privateKey = await importSecretPrivateKey(pair.privateKey);
}, 60_000);

function setup(openable = true) {
  const setSecrets = vi.fn<Executor["setSecrets"]>(() => Promise.resolve());
  const deleteSecrets = vi.fn<Executor["deleteSecrets"]>(() =>
    Promise.resolve()
  );
  const executor = {
    type: "helm",
    setSecrets,
    deleteSecrets,
    status: vi.fn(() =>
      Promise.resolve({
        installed: false,
        workloads: [],
        secretNames: ["API_KEY"],
      })
    ),
  } as unknown as Executor;
  const published: string[] = [];
  const store = createMemoryStore();
  const deps: CommandHandlerDeps = {
    envId: "local-k8s",
    executor,
    store,
    publish: (_topic, payload) => {
      published.push(payload);
      return Promise.resolve();
    },
    openSecret: openable
      ? (ctx, sealed) => openSecret(privateKey, ctx, sealed)
      : undefined,
  };
  const handle = createCommandHandler(deps);
  const results = () =>
    published
      .map((payload) => JSON.parse(payload) as Partial<Result>)
      .filter((message) => message.status !== undefined);
  return { handle, setSecrets, deleteSecrets, published, results, store };
}

let counter = 0;
function command(body: Record<string, unknown>): string {
  counter += 1;
  const now = Date.now();
  return JSON.stringify({
    protocol: PROTOCOL_VERSION,
    requestId: `req_secret_${String(counter).padStart(4, "0")}`,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    target,
    appId: "demo",
    ...body,
  });
}

describe("secret commands", () => {
  it("decrypts the values and hands them to the executor, without leaking them", async () => {
    const { handle, setSecrets, published, results, store } = setup();
    const payload = command({
      action: "secret.set",
      items: [
        {
          name: "API_KEY",
          sealed: await sealSecret(publicKey, context, VALUE),
        },
      ],
    });
    expect(payload).not.toContain(VALUE);
    await handle(payload);

    expect(setSecrets).toHaveBeenCalledTimes(1);
    expect(setSecrets.mock.calls[0]?.slice(0, 3)).toEqual([
      target,
      "demo",
      { API_KEY: VALUE },
    ]);
    expect(results()).toMatchObject([
      { status: "succeeded", snapshot: { secretNames: ["API_KEY"] } },
    ]);
    // 日志、结果、去重用的本地记录里都没有值
    expect(published.join("\n")).not.toContain(VALUE);
    const { requestId } = JSON.parse(payload) as { requestId: string };
    expect(JSON.stringify(store.get(requestId))).not.toContain(VALUE);
  });

  it("refuses a ciphertext that was sealed for another target or name", async () => {
    const { handle, setSecrets, results } = setup();
    const sealed = await sealSecret(
      publicKey,
      { ...context, release: "other", namespace: "other" },
      VALUE
    );
    await handle(
      command({ action: "secret.set", items: [{ name: "API_KEY", sealed }] })
    );
    await handle(
      command({ action: "secret.set", items: [{ name: "RENAMED", sealed }] })
    );

    expect(setSecrets).not.toHaveBeenCalled();
    expect(results()).toMatchObject([
      { status: "failed" },
      { status: "failed" },
    ]);
  });

  it("writes nothing when one of several values cannot be opened", async () => {
    const { handle, setSecrets } = setup();
    await handle(
      command({
        action: "secret.set",
        items: [
          {
            name: "API_KEY",
            sealed: await sealSecret(publicKey, context, VALUE),
          },
          {
            name: "OTHER",
            sealed: await sealSecret(publicKey, context, VALUE),
          },
        ],
      })
    );
    expect(setSecrets).not.toHaveBeenCalled();
  });

  it("fails clearly when the agent has no key pair", async () => {
    const { handle, setSecrets, results } = setup(false);
    await handle(
      command({
        action: "secret.set",
        items: [
          {
            name: "API_KEY",
            sealed: await sealSecret(publicKey, context, VALUE),
          },
        ],
      })
    );
    expect(setSecrets).not.toHaveBeenCalled();
    expect(results()[0]?.error).toContain("没有密钥对");
  });

  it("deletes named variables or the whole secret", async () => {
    const { handle, deleteSecrets } = setup();
    await handle(command({ action: "secret.delete", names: ["API_KEY"] }));
    await handle(command({ action: "secret.delete", all: true }));

    expect(deleteSecrets.mock.calls.map((call) => call[2])).toEqual([
      ["API_KEY"],
      "all",
    ]);
  });

  it("rejects malformed variable names before anything runs", async () => {
    const { handle, deleteSecrets, results } = setup();
    await handle(command({ action: "secret.delete", names: ["bad name;rm"] }));
    expect(deleteSecrets).not.toHaveBeenCalled();
    expect(results()).toMatchObject([{ status: "failed", rejected: true }]);
  });
});
