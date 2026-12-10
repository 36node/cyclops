import { createHash } from "node:crypto";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  chartRegistryHost,
  type NamespaceSecrets,
  patternName,
  REGISTRY_SECRET_NAME,
  type RegistrySnapshot,
  SHARED_SECRET_NAME,
} from "@repo/agent-protocol";
import z from "zod";

import { run, runOrThrow } from "../exec";
import { AGENT_LABEL, ownedByAgent } from "./agent-label";
import { ForeignSecretError, type LogFn, type SecretScope } from "./types";

/**
 * 命名空间级的 Secret（ADR-0004）：共享 Secrets 和仓库凭证，各存成 namespace 里的一个 K8s Secret。
 * 它们不属于任何 helm release，卸载应用不会动它们。
 *
 * 这个文件里经手的是明文：
 * - 写入一律走 kubectl 的标准输入，不放进命令行参数；
 * - 读取 Secret 的命令失败时，错误信息只取 stderr；
 * - 仓库密码交给 helm 时只通过一个只有自己能读的临时文件，用完就删；
 * - 日志里只出现变量名、仓库地址和用户名。
 *
 * 仓库凭证还用于拉镜像：凭证 Secret 登记在 namespace 的 default 服务账号上（imagePullSecrets），
 * 用这个账号的新 Pod 会自动带上它，kubelet 按镜像的仓库地址在里面找登录信息。
 * chart 自己建了服务账号的不在此列，要在 values 里引用这个 Secret。
 *
 * 模式的模板（ADR-0011）也是这两种 Secret，但存在 agent 自己所在的命名空间里，
 * 名字带模式前缀的哈希。部署到派生命名空间前，applyTemplate 把它们写进去。
 *
 * 一个集群里可以有多个 agent（如生产控制端和 UAT 各一个），命名空间里的这两个 Secret 打上
 * 写它的 agent（agent-label.ts）：别的 agent 当它不是 cyclops 建的，不读、不写、不删，
 * 也不拿它去拉 chart 或登记到服务账号上。模板存在 agent 自己的命名空间里，本来就分开。
 */

const REGISTRY_VERSION = /^(0|[1-9][0-9]*)$/;

const MANAGED_LABEL = "cyclops.36node.com/managed";
const KIND_LABEL = "cyclops.36node.com/secret-kind";
const TEMPLATE_LABEL = "cyclops.36node.com/template";
const PATTERN_ANNOTATION = "cyclops.36node.com/pattern";
const TEMPLATE_HASH_LENGTH = 12;
/** 新命名空间的 default 服务账号要过一会儿才出现：最多等这么多次，每次间隔 */
const SERVICE_ACCOUNT_ATTEMPTS = 20;
const SERVICE_ACCOUNT_INTERVAL_MS = 500;
const DOCKER_CONFIG_KEY = ".dockerconfigjson";
const PRIVATE_FILE_MODE = 0o600;

type Kind = "shared" | "registry";

/** Secret 实际在哪：命名空间、名字、标签 */
type Location = {
  namespace: string;
  name: string;
  labels: Record<string, string>;
  annotations?: Record<string, string>;
  template: boolean;
};

type KubeSecret = {
  metadata: { name: string; labels?: Record<string, string> };
  /** 值是 base64 */
  data?: Record<string, string>;
};

type DockerAuth = { username?: string; password?: string; auth?: string };
type DockerConfig = { auths: Record<string, DockerAuth> };

const SECRET_NAMES: Record<Kind, string> = {
  shared: SHARED_SECRET_NAME,
  registry: REGISTRY_SECRET_NAME,
};

const lastLine = (text: string) => text.trim().split("\n").at(-1) ?? "";
const encode = (text: string) => Buffer.from(text, "utf8").toString("base64");
const decode = (text: string) => Buffer.from(text, "base64").toString("utf8");

function parseDockerConfig(secret: KubeSecret | null): DockerConfig {
  const raw = secret?.data?.[DOCKER_CONFIG_KEY];
  if (!raw) {
    return { auths: {} };
  }
  try {
    const parsed = JSON.parse(decode(raw)) as Partial<DockerConfig> | null;
    return { auths: parsed?.auths ?? {} };
  } catch {
    // 内容坏了当作没有：错误信息里不能带出内容
    return { auths: {} };
  }
}

const templateHash = (prefix: string) =>
  createHash("sha256")
    .update(prefix)
    .digest("hex")
    .slice(0, TEMPLATE_HASH_LENGTH);

/** 模板 Secret 的名字：模式前缀的哈希加种类 */
export const templateSecretName = (prefix: string, kind: Kind) =>
  `cyclops-template-${templateHash(prefix)}-${kind}`;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function createNamespaceSecretStore(options: {
  kubectlContext: string[];
  /** 这个 agent 的身份（它所在的 namespace），见 agent-label.ts */
  agentId: string;
  /** 模板存在这个命名空间（agent 自己所在的）；不配就不能用模板 */
  templateNamespace?: string;
  sleep?: (ms: number) => Promise<void>;
}) {
  const context = options.kubectlContext;
  const sleep = options.sleep ?? defaultSleep;

  function locate(scope: SecretScope, kind: Kind): Location {
    if ("namespace" in scope) {
      return {
        namespace: scope.namespace,
        name: SECRET_NAMES[kind],
        labels: {
          [MANAGED_LABEL]: "true",
          [KIND_LABEL]: kind,
          [AGENT_LABEL]: options.agentId,
        },
        template: false,
      };
    }
    if (!options.templateNamespace) {
      throw new Error("agent 不知道自己所在的命名空间，不能保存模板");
    }
    return {
      namespace: options.templateNamespace,
      name: templateSecretName(scope.template, kind),
      labels: {
        [MANAGED_LABEL]: "true",
        [KIND_LABEL]: kind,
        [TEMPLATE_LABEL]: templateHash(scope.template),
      },
      annotations: { [PATTERN_ANNOTATION]: patternName(scope.template) },
      template: true,
    };
  }

  const describeScope = (scope: SecretScope) =>
    "namespace" in scope ? scope.namespace : patternName(scope.template);

  async function read(
    scope: SecretScope,
    kind: Kind
  ): Promise<KubeSecret | null> {
    const where = locate(scope, kind);
    const result = await run("kubectl", [
      ...context,
      "get",
      "secret",
      where.name,
      "-n",
      where.namespace,
      "-o",
      "json",
    ]);
    if (result.code !== 0) {
      if (result.stderr.includes("NotFound")) {
        return null;
      }
      throw new Error(`读取 Secret 失败: ${lastLine(result.stderr)}`);
    }
    return JSON.parse(result.stdout) as KubeSecret;
  }

  /** cyclops 建的、种类对得上；命名空间里的还要是这个 agent 写的（模板本来就在自己的命名空间里） */
  const isOwn = (secret: KubeSecret, scope: SecretScope, kind: Kind) => {
    const labels = secret.metadata.labels;
    return (
      labels?.[MANAGED_LABEL] === "true" &&
      labels?.[KIND_LABEL] === kind &&
      (!("namespace" in scope) || ownedByAgent(labels, options.agentId))
    );
  };

  /** 同名 Secret 已经存在、但不是 cyclops 建的：不读、不写、不删 */
  async function readOwn(
    scope: SecretScope,
    kind: Kind
  ): Promise<KubeSecret | null> {
    const secret = await read(scope, kind);
    if (secret && !isOwn(secret, scope, kind)) {
      const where = locate(scope, kind);
      const owner = secret.metadata.labels?.[AGENT_LABEL];
      throw new ForeignSecretError(where.name, where.namespace, owner);
    }
    return secret;
  }

  /** 凭证可以先于第一次部署录入，所以这里也要能建 namespace；建的时候打上管理标签。模板不用建 */
  async function ensureNamespace(scope: SecretScope, log: LogFn) {
    if (!("namespace" in scope)) {
      return;
    }
    const { namespace } = scope;
    const result = await run("kubectl", [
      ...context,
      "create",
      "namespace",
      namespace,
    ]);
    if (result.code === 0) {
      log(`创建命名空间 ${namespace}`);
      await runOrThrow("kubectl", [
        ...context,
        "label",
        "namespace",
        namespace,
        `${MANAGED_LABEL}=true`,
      ]);
      return;
    }
    if (!result.stderr.includes("AlreadyExists")) {
      throw new Error(`创建 namespace 失败: ${lastLine(result.stderr)}`);
    }
  }

  async function write(input: {
    scope: SecretScope;
    kind: Kind;
    data: Record<string, string>;
    exists: boolean;
  }) {
    const { scope, kind, data, exists } = input;
    const where = locate(scope, kind);
    const manifest = {
      apiVersion: "v1",
      kind: "Secret",
      type: kind === "registry" ? "kubernetes.io/dockerconfigjson" : "Opaque",
      metadata: {
        name: where.name,
        namespace: where.namespace,
        labels: where.labels,
        ...(where.annotations && { annotations: where.annotations }),
      },
      data,
    };
    await runOrThrow(
      "kubectl",
      [...context, exists ? "replace" : "create", "-f", "-"],
      { input: JSON.stringify(manifest), sensitiveOutput: true }
    );
  }

  async function remove(scope: SecretScope, kind: Kind) {
    const where = locate(scope, kind);
    await runOrThrow("kubectl", [
      ...context,
      "delete",
      "secret",
      where.name,
      "-n",
      where.namespace,
      "--ignore-not-found",
    ]);
  }

  async function writeRegistry(
    scope: SecretScope,
    config: DockerConfig,
    exists: boolean
  ) {
    if (Object.keys(config.auths).length === 0) {
      await remove(scope, "registry");
      return;
    }
    await write({
      scope,
      kind: "registry",
      data: { [DOCKER_CONFIG_KEY]: encode(JSON.stringify(config)) },
      exists,
    });
  }

  /**
   * 让 default 服务账号的 imagePullSecrets 里有（或没有）仓库凭证的 Secret。
   * 只增删这一项，别人登记的不动。办不成不算失败：下次部署还会再对一遍。
   */
  async function readServiceAccount(namespace: string, wait: boolean) {
    const attempts = wait ? SERVICE_ACCOUNT_ATTEMPTS : 1;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const result = await run("kubectl", [
        ...context,
        "get",
        "serviceaccount",
        "default",
        "-n",
        namespace,
        "-o",
        "json",
      ]);
      if (result.code === 0) {
        return result.stdout;
      }
      if (attempt < attempts) {
        await sleep(SERVICE_ACCOUNT_INTERVAL_MS);
      }
    }
    return null;
  }

  /** 服务账号的 imagePullSecrets 里加上或去掉仓库凭证；已经是想要的样子就不动 */
  async function patchImagePull(
    namespace: string,
    account: string,
    wanted: boolean,
    log: LogFn
  ) {
    const parsed = z
      .object({
        metadata: z
          .object({ resourceVersion: z.string().optional() })
          .optional(),
        imagePullSecrets: z.array(z.object({ name: z.string() })).default([]),
      })
      .parse(JSON.parse(account));
    const current = parsed.imagePullSecrets;
    const linked = current.some((item) => item.name === REGISTRY_SECRET_NAME);
    if (linked === wanted) {
      return;
    }
    const next = wanted
      ? [...current, { name: REGISTRY_SECRET_NAME }]
      : current.filter((item) => item.name !== REGISTRY_SECRET_NAME);
    await runOrThrow("kubectl", [
      ...context,
      "patch",
      "serviceaccount",
      "default",
      "-n",
      namespace,
      "--type",
      "merge",
      "-p",
      JSON.stringify({
        ...(parsed.metadata?.resourceVersion && {
          metadata: { resourceVersion: parsed.metadata.resourceVersion },
        }),
        imagePullSecrets: next,
      }),
    ]);
    log(
      wanted
        ? "仓库凭证已登记到 default 服务账号，新建的 Pod 拉镜像时会用它"
        : "已从 default 服务账号上撤掉仓库凭证"
    );
  }

  async function ensureImagePull(
    namespace: string,
    wanted: boolean,
    log: LogFn
  ) {
    const account = await readServiceAccount(namespace, wanted);
    if (account === null) {
      throw new Error("无法读取 default 服务账号，凭证同步未完成");
    }
    await patchImagePull(namespace, account, wanted, log);
  }

  async function linkImagePull(
    namespace: string,
    wanted: boolean,
    log: LogFn,
    strict = false
  ) {
    try {
      await ensureImagePull(namespace, wanted, log);
    } catch (error) {
      if (strict) {
        throw error;
      }
      log(
        `登记拉镜像的凭证没有成功：${lastLine(error instanceof Error ? error.message : String(error))}`
      );
    }
  }

  /** 这个命名空间给这个仓库配的登录信息（base64 的「用户名:密码」）；没配就是 undefined */
  async function authFor(
    namespace: string,
    host: string
  ): Promise<string | undefined> {
    const secret = await read({ namespace }, "registry");
    return secret && isOwn(secret, { namespace }, "registry")
      ? parseDockerConfig(secret).auths[host]?.auth
      : undefined;
  }

  /** 共享 Secrets：模板里有、命名空间里没有的键补上；已有的不改。返回补上的键 */
  async function fillShared(namespace: string, prefix: string) {
    const template = await readOwn({ template: prefix }, "shared");
    const source = template?.data ?? {};
    if (Object.keys(source).length === 0) {
      return [];
    }
    const existing = await readOwn({ namespace }, "shared");
    const data = { ...(existing?.data ?? {}) };
    const added = Object.keys(source)
      .filter((name) => data[name] === undefined)
      .sort();
    if (added.length === 0) {
      return [];
    }
    for (const name of added) {
      data[name] = source[name] ?? "";
    }
    await write({
      scope: { namespace },
      kind: "shared",
      data,
      exists: existing !== null,
    });
    return added;
  }

  /** 仓库凭证：模板里的每个仓库地址按模板覆盖；命名空间里另外录的不动。返回改了的地址 */
  async function overlayRegistry(namespace: string, prefix: string) {
    const template = await readOwn({ template: prefix }, "registry");
    const source = parseDockerConfig(template).auths;
    if (Object.keys(source).length === 0) {
      return [];
    }
    const existing = await readOwn({ namespace }, "registry");
    const config = parseDockerConfig(existing);
    const changed = Object.keys(source)
      .filter(
        (host) =>
          JSON.stringify(config.auths[host]) !== JSON.stringify(source[host])
      )
      .sort();
    if (changed.length === 0) {
      return [];
    }
    for (const host of changed) {
      config.auths[host] = source[host] ?? {};
    }
    await writeRegistry({ namespace }, config, existing !== null);
    return changed;
  }

  return {
    authFor,
    async syncRegistry(
      input: {
        namespace: string;
        owner: string;
        version: number;
        entries: RegistrySnapshot;
      },
      log: LogFn
    ) {
      const { namespace, owner, version, entries } = input;
      const scope = { namespace };
      await ensureNamespace(scope, log);
      const name = "cyclops-registry-state";
      const state = await runOrThrow("kubectl", [
        ...context,
        "get",
        "configmap",
        name,
        "-n",
        namespace,
        "--ignore-not-found",
        "-o",
        "json",
      ]);
      const schema = z.object({
        metadata: z.object({
          resourceVersion: z.string(),
          labels: z.record(z.string(), z.string()),
        }),
        data: z.object({
          owner: z.string(),
          version: z.string().regex(REGISTRY_VERSION),
        }),
      });
      const previous = state.stdout.trim()
        ? schema.parse(JSON.parse(state.stdout))
        : null;
      if (
        previous &&
        previous.metadata.labels[AGENT_LABEL] !== options.agentId
      ) {
        throw new Error("仓库同步状态属于其他 agent");
      }
      if (
        previous &&
        (Number(previous.data.version) > version ||
          (Number(previous.data.version) === version &&
            previous.data.owner !== owner))
      ) {
        throw new Error("拒绝过期的仓库凭证快照");
      }
      // Persist the fence before touching credentials. Retrying the same version repairs partial failure.
      await runOrThrow(
        "kubectl",
        [...context, previous ? "replace" : "create", "-f", "-"],
        {
          input: JSON.stringify({
            apiVersion: "v1",
            kind: "ConfigMap",
            metadata: {
              name,
              namespace,
              ...(previous && {
                resourceVersion: previous.metadata.resourceVersion,
              }),
              labels: {
                [AGENT_LABEL]: options.agentId,
                [MANAGED_LABEL]: "true",
              },
            },
            data: { owner, version: String(version) },
          }),
        }
      );
      const existing = await readOwn(scope, "registry");
      const auths = Object.fromEntries(
        entries.map((entry) => [
          entry.host,
          {
            username: entry.username,
            password: entry.password,
            auth: encode(`${entry.username}:${entry.password}`),
          },
        ])
      );
      await writeRegistry(scope, { auths }, existing !== null);
      await linkImagePull(namespace, entries.length > 0, log, true);
      log(`仓库凭证同步完成：版本 ${version}`);
    },

    /**
     * 部署到从模式派生的命名空间前，把模式的模板写进去（ADR-0011）。
     * 命名空间要已经建好。只写不删：模板里删掉的键和仓库地址，命名空间里保留
     */
    async applyTemplate(namespace: string, prefix: string, log: LogFn) {
      const pattern = patternName(prefix);
      const added = await fillShared(namespace, prefix);
      if (added.length > 0) {
        log(`按模式 ${pattern} 的模板补上共享 Secret：${added.join("、")}`);
      }
      const hosts = await overlayRegistry(namespace, prefix);
      if (hosts.length > 0) {
        log(`按模式 ${pattern} 的模板更新仓库凭证：${hosts.join("、")}`);
      }
    },

    /** 部署前对一遍：凭证是早先录入的、或者录入时服务账号还没出现，都在这里补上 */
    async syncImagePull(namespace: string, log: LogFn) {
      const secret = await read({ namespace }, "registry");
      // 同名但不是 cyclops 建的 Secret：登记与否都不是我们的事
      if (secret && !isOwn(secret, { namespace }, "registry")) {
        return;
      }
      await linkImagePull(namespace, secret !== null, log);
    },

    /** 这个命名空间现有的共享 Secret 名和仓库凭证（不含值）。不是 cyclops 建的同名 Secret 当作没有 */
    async list(scope: SecretScope): Promise<NamespaceSecrets> {
      const [shared, registry] = await Promise.all([
        read(scope, "shared"),
        read(scope, "registry"),
      ]);
      const auths =
        registry && isOwn(registry, scope, "registry")
          ? parseDockerConfig(registry).auths
          : {};
      return {
        shared:
          shared && isOwn(shared, scope, "shared")
            ? Object.keys(shared.data ?? {}).sort()
            : [],
        registry: Object.keys(auths)
          .sort()
          .map((host) => ({ host, username: auths[host]?.username ?? "" })),
      };
    },

    async setShared(
      scope: SecretScope,
      values: Record<string, string>,
      log: LogFn
    ) {
      const existing = await readOwn(scope, "shared");
      if (!existing) {
        await ensureNamespace(scope, log);
      }
      const data = { ...(existing?.data ?? {}) };
      for (const [name, value] of Object.entries(values)) {
        data[name] = encode(value);
      }
      await write({
        scope,
        kind: "shared",
        data,
        exists: existing !== null,
      });
      log(
        `已设置${"template" in scope ? `模式 ${describeScope(scope)} 的模板里的` : ""}共享 Secret：${Object.keys(values).sort().join("、")}`
      );
    },

    async deleteShared(scope: SecretScope, names: string[], log: LogFn) {
      const existing = await readOwn(scope, "shared");
      if (!existing) {
        log("没有共享 Secret 可删");
        return;
      }
      const data = { ...(existing.data ?? {}) };
      for (const name of names) {
        delete data[name];
      }
      if (Object.keys(data).length === 0) {
        await remove(scope, "shared");
      } else {
        await write({ scope, kind: "shared", data, exists: true });
      }
      log(`已删除共享 Secret：${names.join("、")}`);
    },

    /** password 是明文 */
    async setRegistry(
      scope: SecretScope,
      credential: { host: string; username: string; password: string },
      log: LogFn
    ) {
      const existing = await readOwn(scope, "registry");
      if (!existing) {
        await ensureNamespace(scope, log);
      }
      const config = parseDockerConfig(existing);
      config.auths[credential.host] = {
        username: credential.username,
        password: credential.password,
        auth: encode(`${credential.username}:${credential.password}`),
      };
      await writeRegistry(scope, config, existing !== null);
      log(
        `已设置${"template" in scope ? `模式 ${describeScope(scope)} 的模板里的` : ""}仓库凭证：${credential.host}（用户 ${credential.username}）`
      );
      if ("namespace" in scope) {
        await linkImagePull(scope.namespace, true, log);
      }
    },

    async deleteRegistry(scope: SecretScope, host: string, log: LogFn) {
      const existing = await readOwn(scope, "registry");
      if (!existing) {
        log("没有仓库凭证可删");
        return;
      }
      const config = parseDockerConfig(existing);
      delete config.auths[host];
      await writeRegistry(scope, config, true);
      log(`已删除仓库凭证：${host}`);
      if ("namespace" in scope) {
        await linkImagePull(
          scope.namespace,
          Object.keys(config.auths).length > 0,
          log
        );
      }
    },

    /**
     * 拉 chart 的 helm 命令都经过这里：这个命名空间配了这个仓库的凭证，就把它写成一个临时的
     * registry config 交给 helm（`--registry-config`），用完删掉；没配就不加参数，
     * helm 沿用 agent 自己的配置（HELM_REGISTRY_CONFIG）或匿名拉取。
     * 只按仓库地址整串相等匹配，别的仓库的凭证不会进这个文件。
     */
    async withRegistryConfig<T>(
      namespace: string,
      chartRef: string,
      use: (args: string[]) => Promise<T>
    ): Promise<T> {
      const host = chartRegistryHost(chartRef);
      const auth = host ? await authFor(namespace, host) : undefined;
      const dir = await mkdtemp(join(tmpdir(), "cyclops-registry-"));
      try {
        const file = join(dir, "config.json");
        await writeFile(
          file,
          JSON.stringify({ auths: host && auth ? { [host]: { auth } } : {} }),
          {
            mode: PRIVATE_FILE_MODE,
          }
        );
        await chmod(file, PRIVATE_FILE_MODE);
        return await use(["--registry-config", file]);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

export type NamespaceSecretStore = ReturnType<
  typeof createNamespaceSecretStore
>;
