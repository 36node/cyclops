/**
 * e2e 验收用的管理端操作（tools/e2e/7-namespace-patterns.sh 调用）：以管理员或指定账号的身份
 * 直接调 services，和界面上的按钮走同一套函数。值从标准输入读，在本进程里用集群公钥加密，
 * 和浏览器里录入一样，明文不发给 cyclops。只在本机验收时用。
 *
 * 用法（在 services 目录，带 .env）：
 *   tsx scripts/e2e-admin.ts pattern-create <集群> <模式> <账号>
 *   tsx scripts/e2e-admin.ts pattern-delete <集群> <模式>
 *   tsx scripts/e2e-admin.ts token <账号> <集群/命名空间或模式>
 *   tsx scripts/e2e-admin.ts shared-set <集群> <命名空间或模式> <账号> <变量名>   # 值从标准输入
 *   tsx scripts/e2e-admin.ts shared-delete <集群> <命名空间或模式> <账号> <变量名>
 *   tsx scripts/e2e-admin.ts registry-set <集群> <命名空间或模式> <账号> <仓库> <用户名>   # 密码从标准输入
 *   tsx scripts/e2e-admin.ts registry-delete <集群> <命名空间或模式> <账号> <仓库>
 *   tsx scripts/e2e-admin.ts namespaces <集群>   # 输出 JSON
 */

import { resultSchema } from "@repo/agent-protocol";
import {
  registryCredentialContext,
  sharedSecretContext,
} from "@repo/agent-protocol/namespace";
import { sealSecret } from "@repo/agent-protocol/secret";

import {
  createNamespacePattern,
  deleteNamespacePattern,
  deleteRegistryCredential,
  deleteSharedSecret,
  getNamespaceSecrets,
  issueUserToken,
  listClusterNamespaces,
  setPatternAccount,
  setRegistryCredential,
  setSharedSecrets,
  type Viewer,
} from "../deploy";
import { getDeployConnection } from "../deploy/connection";
import { deployTopics } from "../deploy/mqtt-token";
import { deliverRequestResult } from "../deploy/request";

const ADMIN: Viewer = { username: "e2e-admin", isAdmin: true };
const as = (username: string): Viewer => ({ username, isAdmin: false });

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function publicKeyOf(viewer: Viewer, environmentId: string, ns: string) {
  const view = await getNamespaceSecrets(viewer, {
    environmentId,
    namespace: ns,
  });
  if (!view.publicKey) {
    throw new Error(`集群 ${environmentId} 还没有上报公钥`);
  }
  return view.publicKey;
}

/**
 * 只收本进程发出的请求的结果（不像 admin 的 listener 那样处理部署结果和上报），
 * 处理完清掉 retained 消息；别的结果留给 cyclops-web
 */
async function listenOwnResults(): Promise<void> {
  const connection = getDeployConnection();
  await connection.subscribe(deployTopics().allResults, async (message) => {
    const result = resultSchema.safeParse(
      JSON.parse(message.payload || "null")
    );
    if (result.success && deliverRequestResult(result.data)) {
      await connection.publish(message.topic, "", { retain: true });
    }
  });
  // subscribe 立即返回；等连上 broker 再发指令（publishCommand 没连上会直接报错）
  for (let i = 0; i < 100 && !connection.connected; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function main(args: string[]): Promise<unknown> {
  const [command, ...rest] = args;
  await listenOwnResults();
  switch (command) {
    case "pattern-create": {
      const [env, pattern, account] = rest as [string, string, string];
      await createNamespacePattern(ADMIN, env, pattern);
      await setPatternAccount(ADMIN, {
        environmentId: env,
        pattern,
        account,
        allowed: true,
      });
      return "ok";
    }
    case "pattern-delete": {
      const [env, pattern] = rest as [string, string];
      await deleteNamespacePattern(ADMIN, env, pattern);
      return "ok";
    }
    case "token": {
      const [account, ref] = rest as [string, string];
      const { token } = await issueUserToken(as(account), {
        name: `e2e-${Date.now()}`,
        namespaces: [ref],
        expiresInDays: 1,
      });
      return token;
    }
    case "shared-set": {
      const [env, ns, account, name] = rest as [string, string, string, string];
      const viewer = as(account);
      const sealed = await sealSecret(
        await publicKeyOf(viewer, env, ns),
        sharedSecretContext(env, ns, name),
        await readStdin()
      );
      await setSharedSecrets(viewer, { environmentId: env, namespace: ns }, [
        { name, sealed },
      ]);
      return "ok";
    }
    case "shared-delete": {
      const [env, ns, account, name] = rest as [string, string, string, string];
      await deleteSharedSecret(
        as(account),
        { environmentId: env, namespace: ns },
        name
      );
      return "ok";
    }
    case "registry-set": {
      const [env, ns, account, host, username] = rest as [
        string,
        string,
        string,
        string,
        string,
      ];
      const viewer = as(account);
      const sealed = await sealSecret(
        await publicKeyOf(viewer, env, ns),
        registryCredentialContext(env, ns, host),
        await readStdin()
      );
      await setRegistryCredential(
        viewer,
        { environmentId: env, namespace: ns },
        { host, username, sealed }
      );
      return "ok";
    }
    case "registry-delete": {
      const [env, ns, account, host] = rest as [string, string, string, string];
      await deleteRegistryCredential(
        as(account),
        { environmentId: env, namespace: ns },
        host
      );
      return "ok";
    }
    case "namespaces": {
      const [env] = rest as [string];
      return JSON.stringify(await listClusterNamespaces(ADMIN, env));
    }
    default:
      throw new Error(`不认识的命令 ${command ?? ""}`);
  }
}

main(process.argv.slice(2)).then(
  (output) => {
    process.stdout.write(`${String(output)}\n`);
    process.exit(0);
  },
  (error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}\n`
    );
    process.exit(1);
  }
);
