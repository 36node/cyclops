import { createHmac } from "node:crypto";

import type { HelmDeployTarget, Target } from "@repo/agent-protocol";

import { run, runOrThrow } from "../exec";
import { ForeignSecretError, type LogFn, MissingSecretsError } from "./types";

/**
 * 应用的 Secret（ADR-0003 第 4 条）：每个目标一个 K8s Secret `<release>-cyclops-secrets`，
 * 和 release 在同一个 namespace。它不属于 helm release，卸载时不会被 helm 删掉。
 *
 * 这个文件里经手的是明文：
 * - 写入一律走 kubectl 的标准输入，不放进命令行参数；
 * - 读取 Secret 的命令失败时，错误信息只取 stderr；
 * - 日志里只出现变量名。
 */

const MANAGED_LABEL = "cyclops.36node.com/managed";
const APP_LABEL = "cyclops.36node.com/app";
/** entered：在 cyclops 里录入的；copied：部署时从来源 profile 复制的（PR 预览），卸载时一起删 */
const ORIGIN_LABEL = "cyclops.36node.com/secret-origin";

type Origin = "entered" | "copied";

type KubeSecret = {
  metadata: { name: string; uid?: string; labels?: Record<string, string> };
  /** 值是 base64 */
  data?: Record<string, string>;
};

export type SecretStoreOptions = {
  kubectlContext: string[];
  /** 计算 secretChecksum 用的密钥，只有 agent 知道（取自它的私钥） */
  checksumKey: string;
};

export const secretNameFor = (target: Target) =>
  `${target.release}-cyclops-secrets`;

const lastLine = (text: string) => text.trim().split("\n").at(-1) ?? "";

export function createSecretStore(options: SecretStoreOptions) {
  const context = options.kubectlContext;

  async function read(target: Target): Promise<KubeSecret | null> {
    const result = await run("kubectl", [
      ...context,
      "get",
      "secret",
      secretNameFor(target),
      "-n",
      target.namespace,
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

  const isManaged = (secret: KubeSecret) =>
    secret.metadata.labels?.[MANAGED_LABEL] === "true";

  /** 同名 Secret 已经存在、但不是 cyclops 为这个应用建的：不读、不写、不删 */
  function assertOwn(secret: KubeSecret, target: Target, appId: string) {
    if (!isManaged(secret) || secret.metadata.labels?.[APP_LABEL] !== appId) {
      throw new ForeignSecretError(secretNameFor(target), target.namespace);
    }
  }

  async function ensureNamespace(namespace: string) {
    const result = await run("kubectl", [
      ...context,
      "create",
      "namespace",
      namespace,
    ]);
    if (result.code !== 0 && !result.stderr.includes("AlreadyExists")) {
      throw new Error(`创建 namespace 失败: ${lastLine(result.stderr)}`);
    }
  }

  async function write(input: {
    target: Target;
    appId: string;
    data: Record<string, string>;
    origin: Origin;
    exists: boolean;
  }) {
    const { target, appId, data, origin, exists } = input;
    const manifest = {
      apiVersion: "v1",
      kind: "Secret",
      type: "Opaque",
      metadata: {
        name: secretNameFor(target),
        namespace: target.namespace,
        labels: {
          [MANAGED_LABEL]: "true",
          [APP_LABEL]: appId,
          [ORIGIN_LABEL]: origin,
        },
      },
      data,
    };
    // create / replace 而不是 apply：apply 会把整份内容再存一遍到 annotation 里，
    // server-side apply 又删不掉别人手工加的 key
    await runOrThrow(
      "kubectl",
      [...context, exists ? "replace" : "create", "-f", "-"],
      { input: JSON.stringify(manifest), sensitiveOutput: true }
    );
  }

  async function remove(target: Target, uid?: string) {
    if (uid) {
      await runOrThrow(
        "kubectl",
        [
          ...context,
          "delete",
          "--raw",
          `/api/v1/namespaces/${target.namespace}/secrets/${secretNameFor(target)}`,
          "-f",
          "-",
        ],
        {
          input: JSON.stringify({
            apiVersion: "v1",
            kind: "DeleteOptions",
            preconditions: { uid },
          }),
        }
      );
      await runOrThrow("kubectl", [
        ...context,
        "wait",
        "--for=delete",
        `secret/${secretNameFor(target)}`,
        "-n",
        target.namespace,
        "--timeout=120s",
      ]);
      return;
    }
    await runOrThrow("kubectl", [
      ...context,
      "delete",
      "secret",
      secretNameFor(target),
      "-n",
      target.namespace,
      "--ignore-not-found",
    ]);
  }

  /**
   * 内容变了它才变，但从它推不出内容：它会出现在 Pod 的 annotation 里（describe 能看到），
   * 所以不能是内容的普通摘要，否则短的值可以被离线猜出来
   */
  function checksum(data: Record<string, string>): string {
    const canonical = JSON.stringify(
      Object.keys(data)
        .sort()
        .map((key) => [key, data[key]])
    );
    return createHmac("sha256", options.checksumKey)
      .update(canonical)
      .digest("hex")
      .slice(0, 32);
  }

  /** 缺的变量从来源目标的 Secret 里复制（同一个应用、同一个集群），返回复制后的内容 */
  async function copyMissing(
    target: HelmDeployTarget,
    existing: KubeSecret | null,
    missing: string[],
    log: LogFn
  ): Promise<Record<string, string>> {
    const data = { ...(existing?.data ?? {}) };
    const spec = target.secrets;
    const source = spec?.copyFrom ? await read(spec.copyFrom) : null;
    if (!(spec?.copyFrom && source)) {
      return data;
    }
    assertOwn(source, spec.copyFrom, spec.appId);
    const copied = missing.filter((name) => source.data?.[name] !== undefined);
    if (copied.length === 0) {
      return data;
    }
    for (const name of copied) {
      data[name] = source.data?.[name] ?? "";
    }
    await ensureNamespace(target.namespace);
    const origin =
      (existing?.metadata.labels?.[ORIGIN_LABEL] as Origin | undefined) ??
      "copied";
    await write({
      target,
      appId: spec.appId,
      data,
      origin,
      exists: existing !== null,
    });
    log(
      `从 ${spec.copyFrom.namespace}/${secretNameFor(spec.copyFrom)} 复制了 Secret：${copied.join("、")}`
    );
    return data;
  }

  return {
    /** Secret 里现有的变量名。不是 cyclops 建的同名 Secret 当作没有 */
    async names(target: Target): Promise<string[]> {
      const secret = await read(target);
      return secret && isManaged(secret)
        ? Object.keys(secret.data ?? {}).sort()
        : [];
    },

    async set(
      target: Target,
      appId: string,
      values: Record<string, string>,
      log: LogFn
    ) {
      const existing = await read(target);
      if (existing) {
        assertOwn(existing, target, appId);
      } else {
        await ensureNamespace(target.namespace);
      }
      const data = { ...(existing?.data ?? {}) };
      for (const [name, value] of Object.entries(values)) {
        data[name] = Buffer.from(value, "utf8").toString("base64");
      }
      // 录入过就不再算「复制来的」，卸载时保留
      await write({
        target,
        appId,
        data,
        origin: "entered",
        exists: existing !== null,
      });
      log(`已设置 Secret：${Object.keys(values).sort().join("、")}`);
    },

    async cleanup(target: Target, appId: string, log: LogFn) {
      const existing = await read(target);
      if (!existing) {
        return;
      }
      assertOwn(existing, target, appId);
      if (!existing.metadata.uid) {
        throw new Error("Secret 缺少 UID，拒绝清理");
      }
      await remove(target, existing.metadata.uid);
      log(`已清理应用 Secret ${secretNameFor(target)}`);
    },

    async delete(
      target: Target,
      appId: string,
      names: string[] | "all",
      log: LogFn
    ) {
      const existing = await read(target);
      if (!existing) {
        log("没有 Secret 可删");
        return;
      }
      assertOwn(existing, target, appId);
      const data = { ...(existing.data ?? {}) };
      if (names !== "all") {
        for (const name of names) {
          delete data[name];
        }
      }
      if (names === "all" || Object.keys(data).length === 0) {
        await remove(target);
        log(`已删除 Secret ${secretNameFor(target)}`);
        return;
      }
      const origin =
        (existing.metadata.labels?.[ORIGIN_LABEL] as Origin | undefined) ??
        "entered";
      await write({ target, appId, data, origin, exists: true });
      log(`已删除 Secret 里的变量：${names.join("、")}`);
    },

    /**
     * 部署前：确认版本声明的变量都有（缺的先尝试从来源目标复制），
     * 返回注入了 cyclops.secretName / cyclops.secretChecksum 的 values。
     * 版本没有声明 Secret 时原样返回，不往 values 里加东西。
     */
    async prepare(
      target: HelmDeployTarget,
      log: LogFn
    ): Promise<Record<string, unknown>> {
      const spec = target.secrets;
      if (!spec || spec.names.length === 0) {
        return target.values;
      }
      const existing = await read(target);
      if (existing) {
        assertOwn(existing, target, spec.appId);
      }
      let data = existing?.data ?? {};
      const missing = spec.names.filter((name) => data[name] === undefined);
      if (missing.length > 0) {
        data = await copyMissing(target, existing, missing, log);
      }
      const stillMissing = spec.names.filter(
        (name) => data[name] === undefined
      );
      if (stillMissing.length > 0) {
        throw new MissingSecretsError(stillMissing);
      }
      const current = target.values.cyclops;
      return {
        ...target.values,
        cyclops: {
          ...(typeof current === "object" && current !== null ? current : {}),
          secretName: secretNameFor(target),
          secretChecksum: checksum(data),
        },
      };
    },

    /** 卸载后：复制来的 Secret 一起删掉（每个 PR 预览都留一份没有意义），录入的保留 */
    async removeIfCopied(target: Target, log: LogFn) {
      const existing = await read(target);
      if (
        existing &&
        isManaged(existing) &&
        existing.metadata.labels?.[ORIGIN_LABEL] === "copied"
      ) {
        await remove(target);
        log(`已删除复制来的 Secret ${secretNameFor(target)}`);
      }
    },
  };
}

export type SecretStore = ReturnType<typeof createSecretStore>;
