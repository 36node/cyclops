import { existsSync, readFileSync, statSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RunOptions, RunResult } from "../exec";

const calls: { command: string; args: string[]; options?: RunOptions }[] = [];
let respond: (command: string, args: string[]) => Partial<RunResult> =
  () => ({});

vi.mock("../exec", () => {
  const run = (command: string, args: string[], options?: RunOptions) => {
    calls.push({ command, args, options });
    return Promise.resolve({
      code: 0,
      stdout: "",
      stderr: "",
      stopped: false,
      ...respond(command, args),
    });
  };
  return {
    run,
    runOrThrow: async (
      command: string,
      args: string[],
      options?: RunOptions
    ) => {
      const result = await run(command, args, options);
      if (result.code !== 0) {
        throw new Error(result.stderr);
      }
      return result;
    },
  };
});

const { createNamespaceSecretStore } = await import("./namespace-secrets");

const MANAGED = "cyclops.36node.com/managed";
const KIND = "cyclops.36node.com/secret-kind";
const PASSWORD = "p4ss-do-not-leak";
const encode = (text: string) => Buffer.from(text).toString("base64");

const registrySecret = (auths: Record<string, unknown>) => ({
  metadata: {
    name: "cyclops-registry-credentials",
    labels: { [MANAGED]: "true", [KIND]: "registry" },
  },
  data: { ".dockerconfigjson": encode(JSON.stringify({ auths })) },
});

const twoHosts = registrySecret({
  "registry.example.com": {
    username: "robot",
    password: PASSWORD,
    auth: encode(`robot:${PASSWORD}`),
  },
  "ghcr.io": { username: "other", password: "x", auth: encode("other:x") },
});

const getSecret = (secret: unknown) => (_command: string, args: string[]) =>
  args.includes("get") ? { stdout: JSON.stringify(secret) } : {};

const notFound = (_command: string, args: string[]) =>
  args.includes("get") ? { code: 1, stderr: "Error: NotFound" } : {};

const log = () => {
  // 测试里不看日志
};

beforeEach(() => {
  calls.length = 0;
  respond = () => ({});
});

describe("namespace secret store", () => {
  const store = createNamespaceSecretStore({ kubectlContext: [] });

  it("同名但不是 cyclops 建的 shared-secrets：拒绝写，列出来也当作没有", async () => {
    respond = getSecret({
      metadata: { name: "shared-secrets" },
      data: { FOO: encode("bar") },
    });
    await expect(
      store.setShared("u-admin", { FOO: "new" }, log)
    ).rejects.toThrow("拒绝使用");
    expect(calls.some((call) => call.args.includes("replace"))).toBe(false);
    expect((await store.list("u-admin")).shared).toEqual([]);
  });

  it("共享 Secret 合并写入，值走标准输入，不进命令行参数", async () => {
    respond = getSecret({
      metadata: {
        name: "shared-secrets",
        labels: { [MANAGED]: "true", [KIND]: "shared" },
      },
      data: { OLD: encode("old") },
    });
    await store.setShared("u-admin", { NEW: PASSWORD }, log);
    const write = calls.find((call) => call.args.includes("replace"));
    const manifest = JSON.parse(write?.options?.input ?? "{}") as {
      data: Record<string, string>;
    };
    expect(Object.keys(manifest.data).sort()).toEqual(["NEW", "OLD"]);
    expect(JSON.stringify(calls.map((call) => call.args))).not.toContain(
      PASSWORD
    );
  });

  it("第一次写时建命名空间并打上管理标签", async () => {
    respond = notFound;
    await store.setRegistry(
      "u-new",
      { host: "ghcr.io", username: "robot", password: PASSWORD },
      log
    );
    const verbs = calls.map((call) => call.args.slice(0, 2).join(" "));
    expect(verbs).toContain("create namespace");
    expect(verbs).toContain("label namespace");
    expect(JSON.stringify(calls.map((call) => call.args))).not.toContain(
      PASSWORD
    );
  });

  it("没有这个仓库的凭证时不加参数", async () => {
    respond = getSecret(twoHosts);
    const use = vi.fn((args: string[]) => Promise.resolve(args));
    // 名字只是相近的仓库不算
    for (const ref of [
      "oci://registry.example.com.evil.io/charts/app",
      "oci://example.com/charts/app",
      "oci://registry.example.com:5000/charts/app",
    ]) {
      expect(await store.withRegistryConfig("u-admin", ref, use)).toEqual([]);
    }
    respond = notFound;
    expect(
      await store.withRegistryConfig(
        "u-admin",
        "oci://registry.example.com/charts/app",
        use
      )
    ).toEqual([]);
  });

  it("有凭证时交给 helm 一个只含这个仓库的私有文件，用完删掉，失败也删", async () => {
    respond = getSecret(twoHosts);
    let file = "";
    await expect(
      store.withRegistryConfig(
        "u-admin",
        "oci://Registry.Example.com/charts/app",
        (args) => {
          expect(args[0]).toBe("--registry-config");
          file = args[1] ?? "";
          const config = JSON.parse(readFileSync(file, "utf8")) as {
            auths: Record<string, unknown>;
          };
          expect(Object.keys(config.auths)).toEqual(["registry.example.com"]);
          // biome-ignore lint/suspicious/noBitwiseOperators: 取文件权限位
          expect(statSync(file).mode & 0o777).toBe(0o600);
          return Promise.reject(new Error("pull failed"));
        }
      )
    ).rejects.toThrow("pull failed");
    expect(file).not.toBe("");
    expect(existsSync(file)).toBe(false);
  });

  it("删掉最后一个仓库凭证时把整个 Secret 删掉", async () => {
    respond = getSecret(
      registrySecret({ "ghcr.io": { username: "a", auth: encode("a:b") } })
    );
    await store.deleteRegistry("u-admin", "ghcr.io", log);
    expect(calls.some((call) => call.args.includes("delete"))).toBe(true);
    expect(calls.some((call) => call.args.includes("replace"))).toBe(false);
  });
});
