import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { type SecretContext, sealSecret } from "@repo/agent-protocol";

import { type ApiConfig, api } from "./api";

/**
 * Secret。值在本机用目标集群的公钥加密，cyclops 只转发密文（ADR-0003）。
 * 值只从标准输入或终端的隐藏输入读：放在参数里会留在 shell 历史和进程列表里。
 *
 * 两种定位方式：
 * - 个人令牌：`--cluster [--namespace] --app <名称>`，和 `cyclops apply` 一致
 * - 应用 token（.cyclops/ 发布的应用）：`--app <id> --cluster --profile`
 */

type Entry = { name: string; set: boolean | null; declared?: boolean };

/** 两种定位方式的接口返回都整理成这个样子 */
type View = {
  cluster: string;
  online: boolean;
  publicKey: string | null;
  publicKeyFingerprint: string | null;
  seal: Omit<SecretContext, "name">;
  entries: Entry[];
};

/** 一种定位方式：接口地址、请求里的定位字段、怎么把返回整理成 View */
type Scope = {
  path: string;
  locator: Record<string, string>;
  label: string;
  toView: (secrets: never) => View;
};

type TargetSecrets = {
  environmentId: string;
  online: boolean;
  publicKey: string | null;
  publicKeyFingerprint: string | null;
  target: { release: string; namespace: string };
  entries: { name: string; declared: boolean; set: boolean | null }[];
};

type Flags = {
  app?: string;
  cluster?: string;
  namespace?: string;
  profile?: string;
};

export function resolveScope(flags: Flags): Scope {
  if (!flags.cluster) {
    throw new Error("secret 需要 --cluster");
  }
  if (!flags.app) {
    throw new Error("secret 需要 --app；共享 Secrets 已取消");
  }
  const cluster = flags.cluster;
  if (flags.profile) {
    if (!flags.app) {
      throw new Error("带 --profile 时需要 --app（应用 id）");
    }
    if (flags.namespace) {
      throw new Error(
        "--profile 和 --namespace 不能一起用：.cyclops/ 发布的应用用 --app <id> --profile，其他用 --namespace --app <名称>"
      );
    }
    const appId = flags.app;
    return {
      path: "/api/deploy/targets/secrets",
      locator: { appId, environmentId: cluster, profile: flags.profile },
      label: `${appId}（集群 ${cluster}，profile ${flags.profile}）`,
      toView: (secrets: TargetSecrets) => ({
        cluster: secrets.environmentId,
        online: secrets.online,
        publicKey: secrets.publicKey,
        publicKeyFingerprint: secrets.publicKeyFingerprint,
        seal: {
          envId: cluster,
          appId,
          namespace: secrets.target.namespace,
          release: secrets.target.release,
        },
        entries: secrets.entries,
      }),
    };
  }
  const where = `${cluster}/${flags.namespace ?? "个人命名空间"}`;
  return {
    path: "/api/deploy/secrets",
    locator: {
      cluster,
      ...(flags.namespace && { namespace: flags.namespace }),
      ...(flags.app && { app: flags.app }),
    },
    label: `应用 ${flags.app}（${where}）`,
    toView: (secrets: View) => secrets,
  };
}

function describe(set: boolean | null): string {
  if (set === null) {
    return "未知";
  }
  return set ? "已设置" : "未设置";
}

function print(view: View) {
  for (const entry of view.entries) {
    console.log(
      `${entry.name}\t${describe(entry.set)}${entry.declared === false ? "\t（最新版本没有声明）" : ""}`
    );
  }
}

async function request(
  config: ApiConfig,
  scope: Scope,
  method: "GET" | "PUT" | "DELETE",
  body?: Record<string, unknown>
): Promise<View> {
  const { secrets } = await api<{ secrets: never }>(
    config,
    method,
    method === "GET"
      ? `${scope.path}?${new URLSearchParams(scope.locator).toString()}`
      : scope.path,
    method === "GET" ? undefined : { ...scope.locator, ...body }
  );
  return scope.toView(secrets);
}

const ENTER = new Set(["\r", "\n", "\u0004"]);
const BACKSPACE = new Set(["\u007f", "\b"]);
const CTRL_C = "\u0003";

/** 在终端里输入值，不回显。只读一行；多行的值用管道传 */
function promptHidden(label: string): Promise<string> {
  const { stdin } = process;
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error?: Error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (ENTER.has(char)) {
          finish();
          return;
        }
        if (char === CTRL_C) {
          finish(new Error("已取消"));
          return;
        }
        value = BACKSPACE.has(char) ? value.slice(0, -1) : value + char;
      }
    };
    process.stderr.write(label);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdin.resume();
  });
}

/** 有管道就从标准输入读（原样，不去掉换行）；在终端里就隐藏输入 */
async function readValue(name: string): Promise<string> {
  const value = process.stdin.isTTY
    ? await promptHidden(`${name} 的值（不回显）: `)
    : await text(process.stdin);
  if (value === "") {
    throw new Error("值是空的");
  }
  return value;
}

async function setSecret(config: ApiConfig, scope: Scope, names: string[]) {
  const [name] = names;
  if (!name || names.length !== 1) {
    throw new Error(
      "secret set 一次设置一个变量：cyclops secret set <变量名> ..."
    );
  }
  // 先问接口再读值：定位或权限不对时不用白输一遍
  const current = await request(config, scope, "GET");
  if (!current.online) {
    throw new Error(`集群 ${current.cluster} 的 agent 不在线，现在不能设置`);
  }
  if (!current.publicKey) {
    throw new Error(`集群 ${current.cluster} 的 agent 还没有上报公钥`);
  }
  const value = await readValue(name);
  const sealed = await sealSecret(
    current.publicKey,
    { ...current.seal, name },
    value
  );
  const view = await request(config, scope, "PUT", {
    items: [{ name, sealed }],
  });
  console.log(
    `已设置 ${name}：${scope.label}，公钥指纹 ${current.publicKeyFingerprint ?? "?"}`
  );
  print(view);
}

async function deleteSecrets(
  config: ApiConfig,
  scope: Scope,
  names: string[],
  all: boolean
) {
  if (!all && names.length === 0) {
    throw new Error("secret delete 需要变量名，或 --all");
  }
  print(
    await request(config, scope, "DELETE", all ? { all: true } : { names })
  );
}

export async function secret(config: ApiConfig, argv: string[]) {
  const [sub, ...rest] = argv;
  const { values: flags, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      app: { type: "string" },
      cluster: { type: "string" },
      namespace: { type: "string" },
      profile: { type: "string" },
      // 变量名的旧写法，现在直接写在子命令后面
      name: { type: "string", multiple: true, default: [] },
      all: { type: "boolean", default: false },
    },
  });
  if (sub !== "list" && sub !== "set" && sub !== "delete") {
    throw new Error("secret 的子命令是 list、set、delete");
  }
  const scope = resolveScope(flags);
  const names = [...positionals, ...flags.name];
  if (sub === "list") {
    print(await request(config, scope, "GET"));
  } else if (sub === "set") {
    await setSecret(config, scope, names);
  } else {
    await deleteSecrets(config, scope, names, flags.all);
  }
}
