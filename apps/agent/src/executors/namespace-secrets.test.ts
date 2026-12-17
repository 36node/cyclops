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

const { createNamespaceSecretStore, templateSecretName } = await import(
  "./namespace-secrets"
);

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
  const store = createNamespaceSecretStore({
    kubectlContext: [],
    agentId: "cyclops-agent",
    templateNamespace: "cyclops-agent",
    sleep: () => Promise.resolve(),
  });

  it("列出共享 Secret 时不读取或返回仓库凭证", async () => {
    respond = notFound;
    expect(await store.list({ namespace: "u-admin" })).toEqual({ shared: [] });
    expect(
      calls.some((call) => call.args.includes("cyclops-registry-credentials"))
    ).toBe(false);
  });

  it("同名但不是 cyclops 建的 shared-secrets：拒绝写，列出来也当作没有", async () => {
    respond = getSecret({
      metadata: { name: "shared-secrets" },
      data: { FOO: encode("bar") },
    });
    await expect(
      store.setShared({ namespace: "u-admin" }, { FOO: "new" }, log)
    ).rejects.toThrow("拒绝使用");
    expect(calls.some((call) => call.args.includes("replace"))).toBe(false);
    expect((await store.list({ namespace: "u-admin" })).shared).toEqual([]);
  });

  it("共享 Secret 合并写入，值走标准输入，不进命令行参数", async () => {
    respond = getSecret({
      metadata: {
        name: "shared-secrets",
        labels: { [MANAGED]: "true", [KIND]: "shared" },
      },
      data: { OLD: encode("old") },
    });
    await store.setShared({ namespace: "u-admin" }, { NEW: PASSWORD }, log);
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
      { namespace: "u-new" },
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

  it("没有凭证时传空配置，防止使用 agent 环境凭证", async () => {
    respond = getSecret(twoHosts);
    const use = vi.fn((args: string[]) => {
      expect(args[0]).toBe("--registry-config");
      expect(JSON.parse(readFileSync(args[1] ?? "", "utf8"))).toEqual({
        auths: {},
      });
      return Promise.resolve([]);
    });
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
    await store.deleteRegistry({ namespace: "u-admin" }, "ghcr.io", log);
    expect(calls.some((call) => call.args.includes("delete"))).toBe(true);
    expect(calls.some((call) => call.args.includes("replace"))).toBe(false);
  });

  describe("拉镜像：凭证登记在 default 服务账号上", () => {
    const oneHost = registrySecret({
      "ghcr.io": { username: "a", auth: encode("a:b") },
    });
    const patches = () =>
      calls
        .filter((call) => call.args.includes("patch"))
        .map((call) => JSON.parse(call.args.at(-1) ?? "{}"));
    /** 按要查的东西分别应答 */
    const cluster =
      (secret: unknown, account: unknown) =>
      (_command: string, args: string[]) => {
        if (!args.includes("get")) {
          return {};
        }
        const found = args.includes("serviceaccount") ? account : secret;
        return found
          ? { stdout: JSON.stringify(found) }
          : { code: 1, stderr: "Error: NotFound" };
      };

    it("设置凭证后登记上去，别人登记的保留", async () => {
      respond = cluster(null, { imagePullSecrets: [{ name: "theirs" }] });
      await store.setRegistry(
        { namespace: "u-admin" },
        { host: "ghcr.io", username: "a", password: PASSWORD },
        log
      );
      expect(patches()).toEqual([
        {
          imagePullSecrets: [
            { name: "theirs" },
            { name: "cyclops-registry-credentials" },
          ],
        },
      ]);
      const patch = calls.find((call) => call.args.includes("patch"));
      expect(patch?.args.join(" ")).not.toContain(PASSWORD);
    });

    it("已经登记过就不再改", async () => {
      respond = cluster(oneHost, {
        imagePullSecrets: [{ name: "cyclops-registry-credentials" }],
      });
      await store.syncImagePull("u-admin", log);
      expect(patches()).toEqual([]);
    });

    it("删掉最后一条凭证时撤掉登记，还有别的凭证时不撤", async () => {
      const account = {
        imagePullSecrets: [
          { name: "theirs" },
          { name: "cyclops-registry-credentials" },
        ],
      };
      respond = cluster(oneHost, account);
      await store.deleteRegistry({ namespace: "u-admin" }, "ghcr.io", log);
      expect(patches()).toEqual([{ imagePullSecrets: [{ name: "theirs" }] }]);

      calls.length = 0;
      respond = cluster(twoHosts, account);
      await store.deleteRegistry({ namespace: "u-admin" }, "ghcr.io", log);
      expect(patches()).toEqual([]);
    });

    it("部署前补登记：早先录入的凭证、凭证已经没了的，都对齐", async () => {
      respond = cluster(oneHost, {});
      await store.syncImagePull("u-admin", log);
      expect(patches()).toEqual([
        { imagePullSecrets: [{ name: "cyclops-registry-credentials" }] },
      ]);

      calls.length = 0;
      respond = cluster(null, {
        imagePullSecrets: [{ name: "cyclops-registry-credentials" }],
      });
      await store.syncImagePull("u-admin", log);
      expect(patches()).toEqual([{ imagePullSecrets: [] }]);
    });

    it("服务账号还没出现、同名 Secret 不是 cyclops 建的：不动，也不报错", async () => {
      respond = cluster(oneHost, null);
      await store.syncImagePull("u-admin", log);
      expect(patches()).toEqual([]);

      respond = cluster(
        { metadata: { name: "cyclops-registry-credentials" } },
        { imagePullSecrets: [] }
      );
      await store.syncImagePull("u-admin", log);
      expect(patches()).toEqual([]);
    });
  });

  describe("模式的模板（ADR-0011）", () => {
    const PREFIX = "my-app-pr-";
    const AGENT_NS = "cyclops-agent";
    const tplShared = templateSecretName(PREFIX, "shared");
    const tplRegistry = templateSecretName(PREFIX, "registry");
    const own = (name: string, kind: string, data: Record<string, string>) => ({
      metadata: { name, labels: { [MANAGED]: "true", [KIND]: kind } },
      data,
    });
    /** 按「命名空间/Secret 名」应答；服务账号按 accountAfter 次查询后才出现 */
    const cluster =
      (secrets: Record<string, unknown>, accountAfter = 0) =>
      (_command: string, args: string[]) => {
        if (!args.includes("get")) {
          return {};
        }
        const namespace = args[args.indexOf("-n") + 1];
        if (args.includes("serviceaccount")) {
          const seen = calls.filter((call) =>
            call.args.includes("serviceaccount")
          ).length;
          return seen > accountAfter
            ? { stdout: JSON.stringify({}) }
            : { code: 1, stderr: "Error: NotFound" };
        }
        const name = args[args.indexOf("secret") + 1];
        const found = secrets[`${namespace}/${name}`];
        return found
          ? { stdout: JSON.stringify(found) }
          : { code: 1, stderr: "Error: NotFound" };
      };
    const written = () =>
      calls
        .filter(
          (call) =>
            call.args.includes("create") || call.args.includes("replace")
        )
        .filter((call) => call.options?.input)
        .map(
          (call) =>
            JSON.parse(call.options?.input ?? "{}") as {
              metadata: {
                name: string;
                namespace: string;
                annotations?: Record<string, string>;
              };
              data: Record<string, string>;
            }
        );

    it("模板存在 agent 自己的命名空间里，不建命名空间、不碰服务账号", async () => {
      respond = cluster({});
      await store.setShared(
        { template: PREFIX },
        { DB_PASSWORD: PASSWORD },
        log
      );
      const [manifest] = written();
      expect(manifest?.metadata.namespace).toBe(AGENT_NS);
      expect(manifest?.metadata.name).toBe(tplShared);
      expect(manifest?.metadata.annotations).toEqual({
        "cyclops.36node.com/pattern": "my-app-pr-*",
      });
      const verbs = calls.map((call) => call.args.slice(0, 2).join(" "));
      expect(verbs).not.toContain("create namespace");
      expect(verbs.some((verb) => verb.includes("serviceaccount"))).toBe(false);
    });

    it("共享 Secrets 只补缺的键，已有的不改", async () => {
      respond = cluster({
        [`${AGENT_NS}/${tplShared}`]: own(tplShared, "shared", {
          DB_PASSWORD: encode("from-template"),
          REDIS_PASSWORD: encode("redis"),
        }),
        "my-app-pr-22/shared-secrets": own("shared-secrets", "shared", {
          DB_PASSWORD: encode("already-set"),
        }),
      });
      await store.applyTemplate("my-app-pr-22", PREFIX, log);
      const [manifest] = written();
      expect(manifest?.metadata.namespace).toBe("my-app-pr-22");
      expect(manifest?.data).toEqual({
        DB_PASSWORD: encode("already-set"),
        REDIS_PASSWORD: encode("redis"),
      });
    });

    it("仓库凭证按模板覆盖同一个地址，命名空间另外录的保留；没变化不写", async () => {
      const fresh = {
        username: "robot",
        password: "new",
        auth: encode("robot:new"),
      };
      respond = cluster({
        [`${AGENT_NS}/${tplRegistry}`]: {
          ...registrySecret({ "registry.example.com": fresh }),
          metadata: {
            name: tplRegistry,
            labels: { [MANAGED]: "true", [KIND]: "registry" },
          },
        },
        "my-app-pr-22/cyclops-registry-credentials": twoHosts,
      });
      await store.applyTemplate("my-app-pr-22", PREFIX, log);
      const [manifest] = written();
      const config = JSON.parse(
        Buffer.from(
          manifest?.data[".dockerconfigjson"] ?? "",
          "base64"
        ).toString()
      ) as { auths: Record<string, unknown> };
      expect(config.auths["registry.example.com"]).toEqual(fresh);
      expect(Object.keys(config.auths).sort()).toEqual([
        "ghcr.io",
        "registry.example.com",
      ]);

      calls.length = 0;
      respond = cluster({
        [`${AGENT_NS}/${tplRegistry}`]: {
          ...registrySecret({ "registry.example.com": fresh }),
          metadata: {
            name: tplRegistry,
            labels: { [MANAGED]: "true", [KIND]: "registry" },
          },
        },
        "my-app-pr-22/cyclops-registry-credentials": registrySecret({
          "registry.example.com": fresh,
        }),
      });
      await store.applyTemplate("my-app-pr-22", PREFIX, log);
      expect(written()).toEqual([]);
    });

    it("没有模板时什么都不写", async () => {
      respond = cluster({});
      await store.applyTemplate("my-app-pr-22", PREFIX, log);
      expect(written()).toEqual([]);
    });

    it("新命名空间：等 default 服务账号出现后再登记拉镜像凭证", async () => {
      respond = cluster(
        {
          "my-app-pr-22/cyclops-registry-credentials": registrySecret({
            "ghcr.io": { username: "a", auth: encode("a:b") },
          }),
        },
        3
      );
      await store.syncImagePull("my-app-pr-22", log);
      expect(
        calls.filter((call) => call.args.includes("serviceaccount")).length
      ).toBe(5);
      expect(calls.some((call) => call.args.includes("patch"))).toBe(true);
    });
  });

  describe("一个集群里有多个 agent", () => {
    const AGENT = "cyclops.36node.com/agent";
    const uat = createNamespaceSecretStore({
      kubectlContext: [],
      agentId: "cyclops-uat",
      templateNamespace: "cyclops-uat",
      sleep: () => Promise.resolve(),
    });
    const owned = (agent?: string) => ({
      metadata: {
        name: "shared-secrets",
        labels: {
          [MANAGED]: "true",
          [KIND]: "shared",
          ...(agent && { [AGENT]: agent }),
        },
      },
      data: { FOO: encode("bar") },
    });
    const withAgent = (agent?: string) => ({
      ...twoHosts,
      metadata: {
        ...twoHosts.metadata,
        labels: {
          ...twoHosts.metadata.labels,
          ...(agent && { [AGENT]: agent }),
        },
      },
    });

    it("写入时打上自己的 agent 标签", async () => {
      respond = getSecret(owned("cyclops-uat"));
      await uat.setShared({ namespace: "shop" }, { NEW: PASSWORD }, log);
      const write = calls.find((call) => call.args.includes("replace"));
      const manifest = JSON.parse(write?.options?.input ?? "{}") as {
        metadata: { labels: Record<string, string> };
      };
      expect(manifest.metadata.labels[AGENT]).toBe("cyclops-uat");
    });

    it("另一个 agent 写的：拒绝改，列出来当作没有", async () => {
      respond = getSecret(owned("cyclops"));
      await expect(
        uat.setShared({ namespace: "shop" }, { FOO: "new" }, log)
      ).rejects.toThrow("另一个 cyclops agent（cyclops）");
      expect(calls.some((call) => call.args.includes("replace"))).toBe(false);
      expect((await uat.list({ namespace: "shop" })).shared).toEqual([]);
    });

    it("没有 agent 标签的旧 Secret 只算默认 agent 的", async () => {
      respond = getSecret(owned());
      await expect(
        uat.deleteShared({ namespace: "shop" }, ["FOO"], log)
      ).rejects.toThrow("拒绝使用");
      expect((await store.list({ namespace: "shop" })).shared).toEqual(["FOO"]);
    });

    it("另一个 agent 的仓库凭证：不拿来拉 chart，也不登记到服务账号", async () => {
      respond = getSecret(withAgent("cyclops"));
      expect(await uat.authFor("shop", "registry.example.com")).toBeUndefined();
      calls.length = 0;
      await uat.syncImagePull("shop", log);
      expect(calls.some((call) => call.args.includes("patch"))).toBe(false);
      expect(
        await store.authFor("shop", "registry.example.com")
      ).toBeUndefined();
      respond = getSecret(withAgent("cyclops-agent"));
      expect(await store.authFor("shop", "registry.example.com")).toBeDefined();
    });
  });
});

describe("account registry snapshots", () => {
  const store = createNamespaceSecretStore({
    kubectlContext: [],
    agentId: "cyclops-agent",
    templateNamespace: "cyclops-agent",
    sleep: () => Promise.resolve(),
  });
  const snapshot = {
    namespace: "preview",
    owner: "alice",
    version: 3,
    entries: [
      { host: "new.example.com", username: "robot", password: PASSWORD },
    ],
  };
  const serviceAccount = { imagePullSecrets: [{ name: "custom" }] };
  function replies(version = "2", unavailable = false) {
    respond = (_command, args) => {
      if (!args.includes("get")) {
        return {};
      }
      if (args.includes("configmap")) {
        return {
          stdout: JSON.stringify({
            metadata: {
              resourceVersion: "1",
              labels: { "cyclops.36node.com/agent": "cyclops-agent" },
            },
            data: { owner: "alice", version },
          }),
        };
      }
      if (args.includes("serviceaccount")) {
        return unavailable
          ? { code: 1, stderr: "unavailable" }
          : { stdout: JSON.stringify(serviceAccount) };
      }
      if (args.includes("secret")) {
        return { stdout: JSON.stringify(twoHosts) };
      }
      return { stdout: "Active" };
    };
  }
  it("全量替换仓库地址并保留其他 imagePullSecrets", async () => {
    replies();
    await store.syncRegistry(snapshot, log);
    const write = calls.find((call) =>
      call.options?.input?.includes("kubernetes.io/dockerconfigjson")
    );
    const object = JSON.parse(write?.options?.input ?? "{}");
    const config = JSON.parse(
      Buffer.from(object.data[".dockerconfigjson"], "base64").toString()
    );
    expect(Object.keys(config.auths)).toEqual(["new.example.com"]);
    const patch = calls.find((call) => call.args.includes("patch"));
    expect(JSON.parse(patch?.args.at(-1) ?? "{}")).toMatchObject({
      imagePullSecrets: [
        { name: "custom" },
        { name: "cyclops-registry-credentials" },
      ],
    });
    expect(calls.flatMap((call) => call.args).join(" ")).not.toContain(
      PASSWORD
    );
  });
  it("拒绝迟到版本，不改凭证和服务账号", async () => {
    replies("4");
    await expect(store.syncRegistry(snapshot, log)).rejects.toThrow("过期");
    expect(
      calls.some(
        (call) => call.args.includes("replace") || call.args.includes("patch")
      )
    ).toBe(false);
  });
  it("服务账号登记失败不报告同步成功，同版本可重试", async () => {
    replies("3", true);
    await expect(store.syncRegistry(snapshot, log)).rejects.toThrow(
      "同步未完成"
    );
    replies("3");
    await expect(store.syncRegistry(snapshot, log)).resolves.toBeUndefined();
  });
  it("删除最后一条凭证移除默认引用，保留自管引用", async () => {
    replies();
    serviceAccount.imagePullSecrets.push({
      name: "cyclops-registry-credentials",
    });
    try {
      await store.syncRegistry({ ...snapshot, entries: [] }, log);
      expect(
        calls.some(
          (call) =>
            call.args.includes("delete") &&
            call.args.includes("cyclops-registry-credentials")
        )
      ).toBe(true);
      const patch = calls.find((call) => call.args.includes("patch"));
      expect(JSON.parse(patch?.args.at(-1) ?? "{}").imagePullSecrets).toEqual([
        { name: "custom" },
      ]);
    } finally {
      serviceAccount.imagePullSecrets.pop();
    }
  });
});
