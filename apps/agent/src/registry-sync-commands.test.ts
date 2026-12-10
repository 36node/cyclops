import {
  generateSecretKeyPair,
  importSecretPrivateKey,
  namespaceTarget,
  openSecret,
  registrySyncContext,
  sealSecret,
} from "@repo/agent-protocol";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createCommandHandler } from "./agent";
import type { Executor } from "./executors/types";
import { createMemoryStore } from "./store";

let publicKey: string;
let privateKey: CryptoKey;
beforeAll(async () => {
  const pair = await generateSecretKeyPair();
  publicKey = pair.publicKey;
  privateKey = await importSecretPrivateKey(pair.privateKey);
}, 60_000);

function setup() {
  const syncRegistry = vi.fn(() => Promise.resolve());
  const output: string[] = [];
  const handle = createCommandHandler({
    envId: "cluster",
    executor: { type: "helm", syncRegistry } as unknown as Executor,
    store: createMemoryStore(),
    openSecret: (context, sealed) => openSecret(privateKey, context, sealed),
    publish: (_topic, payload) => {
      output.push(payload);
      return Promise.resolve();
    },
    protectedNamespaces: ["kube-system"],
  });
  return { handle, syncRegistry, output };
}
const entries = [
  { host: "registry.test", username: "robot", password: "never-log-me" },
];
const command = (
  sealed: Awaited<ReturnType<typeof sealSecret>>,
  overrides = {}
) =>
  JSON.stringify({
    protocol: 1,
    requestId: "registry-sync-1",
    action: "registry.sync",
    target: namespaceTarget("preview"),
    owner: "alice",
    version: 7,
    sealed,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  });

describe("registry snapshots", () => {
  it("绑定账号、目标与版本，密码不出现在结果和日志", async () => {
    const { handle, syncRegistry, output } = setup();
    const sealed = await sealSecret(
      publicKey,
      registrySyncContext("cluster", "preview", "alice", 7),
      JSON.stringify(entries)
    );
    await handle(command(sealed));
    expect(syncRegistry).toHaveBeenCalledWith(
      { namespace: "preview", owner: "alice", version: 7, entries },
      expect.any(Function)
    );
    expect(output.join("\n")).not.toContain("never-log-me");
    await handle(command(sealed));
    expect(syncRegistry).toHaveBeenCalledTimes(1);
  });
  it("篡改版本或归属以及受保护目标不执行", async () => {
    const sealed = await sealSecret(
      publicKey,
      registrySyncContext("cluster", "preview", "alice", 7),
      JSON.stringify(entries)
    );
    for (const overrides of [
      { version: 8 },
      { owner: "bob" },
      { target: namespaceTarget("kube-system") },
    ]) {
      const { handle, syncRegistry, output } = setup();
      await handle(command(sealed, overrides));
      expect(syncRegistry).not.toHaveBeenCalled();
      expect(output.join("\n")).not.toContain("never-log-me");
    }
  });
});
