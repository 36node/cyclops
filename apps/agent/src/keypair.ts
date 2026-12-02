import {
  generateSecretKeyPair,
  publicKeyFingerprint,
} from "@repo/agent-protocol";

import { run } from "./exec";

/**
 * 这个集群接收 Secret 用的密钥对（ADR-0003 第 4 条）。私钥存在 agent 所在 namespace 的
 * 一个 K8s Secret 里，不离开集群；公钥随 presence 上报给 cyclops。
 * 首次启动时生成，之后沿用。删掉这个 Secret 再重启 agent 就是轮换密钥。
 */

const KEYPAIR_SECRET = "cyclops-agent-keypair";

export type AgentKeyPair = {
  publicKey: string;
  privateKey: string;
  fingerprint: string;
};

type StoredKeyPair = { data?: { publicKey?: string; privateKey?: string } };

const decode = (value: string) => Buffer.from(value, "base64").toString("utf8");
const encode = (value: string) => Buffer.from(value, "utf8").toString("base64");

export async function loadOrCreateKeyPair(options: {
  kubectlContext: string[];
  namespace: string;
}): Promise<AgentKeyPair> {
  const { kubectlContext, namespace } = options;

  async function load(): Promise<AgentKeyPair | null> {
    const result = await run("kubectl", [
      ...kubectlContext,
      "get",
      "secret",
      KEYPAIR_SECRET,
      "-n",
      namespace,
      "-o",
      "json",
    ]);
    if (result.code !== 0) {
      if (result.stderr.includes("NotFound")) {
        return null;
      }
      throw new Error(
        `读取密钥对失败: ${result.stderr.trim().split("\n").at(-1) ?? ""}`
      );
    }
    const stored = JSON.parse(result.stdout) as StoredKeyPair;
    if (!(stored.data?.publicKey && stored.data.privateKey)) {
      throw new Error(`Secret ${KEYPAIR_SECRET} 的内容不完整`);
    }
    const publicKey = decode(stored.data.publicKey);
    return {
      publicKey,
      privateKey: decode(stored.data.privateKey),
      fingerprint: await publicKeyFingerprint(publicKey),
    };
  }

  const existing = await load();
  if (existing) {
    return existing;
  }

  const pair = await generateSecretKeyPair();
  const created = await run(
    "kubectl",
    [...kubectlContext, "create", "-f", "-"],
    {
      input: JSON.stringify({
        apiVersion: "v1",
        kind: "Secret",
        type: "Opaque",
        metadata: { name: KEYPAIR_SECRET, namespace },
        data: {
          publicKey: encode(pair.publicKey),
          privateKey: encode(pair.privateKey),
        },
      }),
    }
  );
  if (created.code !== 0) {
    // 另一个 agent 实例（滚动更新时新旧两个 Pod）抢先建好了：用它的
    const raced = created.stderr.includes("AlreadyExists")
      ? await load()
      : null;
    if (raced) {
      return raced;
    }
    throw new Error(
      `保存密钥对失败: ${created.stderr.trim().split("\n").at(-1) ?? ""}`
    );
  }
  return {
    ...pair,
    fingerprint: await publicKeyFingerprint(pair.publicKey),
  };
}
