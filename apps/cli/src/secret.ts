import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { sealSecret } from "@repo/agent-protocol";

import { type ApiConfig, api } from "./api";

type TargetSecrets = {
  environmentId: string;
  online: boolean;
  publicKey: string | null;
  publicKeyFingerprint: string | null;
  target: { release: string; namespace: string };
  entries: { name: string; declared: boolean; set: boolean | null }[];
};

const PATH = "/api/deploy/targets/secrets";

function describe(set: boolean | null): string {
  if (set === null) {
    return "未知";
  }
  return set ? "已设置" : "未设置";
}

function print(secrets: TargetSecrets) {
  for (const entry of secrets.entries) {
    console.log(
      `${entry.name}\t${describe(entry.set)}${entry.declared ? "" : "\t（最新版本没有声明）"}`
    );
  }
}

type Ref = { appId: string; environmentId: string; profile: string };

const load = async (config: ApiConfig, ref: Ref) =>
  (
    await api<{ secrets: TargetSecrets }>(
      config,
      "GET",
      `${PATH}?${new URLSearchParams(ref).toString()}`
    )
  ).secrets;

/** 从标准输入读值，在本机用目标集群的公钥加密后提交 */
async function setSecret(config: ApiConfig, ref: Ref, names: string[]) {
  const [name] = names;
  if (!name || names.length !== 1) {
    throw new Error("secret set 需要一个 --name");
  }
  if (process.stdin.isTTY) {
    throw new Error(
      "secret set 从标准输入读值，如 printf '%s' \"$VALUE\" | cyclops secret set ..."
    );
  }
  const value = await text(process.stdin);
  if (value === "") {
    throw new Error("值是空的");
  }
  const current = await load(config, ref);
  if (!current.publicKey) {
    throw new Error(`集群 ${ref.environmentId} 的 agent 还没有上报公钥`);
  }
  const sealed = await sealSecret(
    current.publicKey,
    {
      envId: ref.environmentId,
      appId: ref.appId,
      namespace: current.target.namespace,
      release: current.target.release,
      name,
    },
    value
  );
  const { secrets } = await api<{ secrets: TargetSecrets }>(
    config,
    "PUT",
    PATH,
    { ...ref, items: [{ name, sealed }] }
  );
  console.log(
    `已设置 ${name}（集群 ${ref.environmentId}，公钥指纹 ${current.publicKeyFingerprint ?? "?"}）`
  );
  print(secrets);
}

async function deleteSecrets(
  config: ApiConfig,
  ref: Ref,
  names: string[],
  all: boolean
) {
  if (!all && names.length === 0) {
    throw new Error("secret delete 需要 --name 或 --all");
  }
  const { secrets } = await api<{ secrets: TargetSecrets }>(
    config,
    "DELETE",
    PATH,
    { ...ref, ...(all ? { all: true } : { names }) }
  );
  print(secrets);
}

/**
 * 应用的 Secret。值在本机用目标集群的公钥加密，cyclops 只转发密文（ADR-0003）。
 * 值只从标准输入读：放在参数里会留在 shell 历史和进程列表里。
 */
export async function secret(config: ApiConfig, argv: string[]) {
  const [sub, ...rest] = argv;
  const { values: flags } = parseArgs({
    args: rest,
    options: {
      app: { type: "string" },
      cluster: { type: "string" },
      profile: { type: "string" },
      name: { type: "string", multiple: true, default: [] },
      all: { type: "boolean", default: false },
    },
  });
  if (!(flags.app && flags.cluster && flags.profile)) {
    throw new Error("secret 需要 --app、--cluster、--profile");
  }
  const ref = {
    appId: flags.app,
    environmentId: flags.cluster,
    profile: flags.profile,
  };
  if (sub === "list") {
    print(await load(config, ref));
  } else if (sub === "set") {
    await setSecret(config, ref, flags.name);
  } else if (sub === "delete") {
    await deleteSecrets(config, ref, flags.name, flags.all);
  } else {
    throw new Error("secret 的子命令是 list、set、delete");
  }
}
