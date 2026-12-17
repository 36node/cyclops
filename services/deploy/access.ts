import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import {
  AGENT_USER_PREFIX,
  type AgentType,
  agentUsername,
  createTopics,
  nameSchema,
} from "@repo/agent-protocol";
import { env } from "@repo/config";
import { ConfigAuditOperation, db } from "@repo/db";
import { matchTopicFilter } from "@repo/mqtt/connection";

import { audit } from "./audit";
import { fromDeployType, toDeployType } from "./environment";
import { EnvironmentExistsError, EnvironmentNotFoundError } from "./errors";
import {
  resolveUserToken,
  type TokenActor,
  USER_TOKEN_PATTERN,
} from "./user-token";

/**
 * 谁能连 MQTT、能收发哪些 topic，以及谁能调部署 API（ADR-0002 第 5、6 条）。
 *
 * - 每个集群一份 agent 凭证（`cya_`），用它换 MQTT JWT（mqtt-token.ts，ADR-0008），
 *   token 只能收发 `<root>/env/<自己>/…`。
 * - cyclops 自己签 token，可以收发这个前缀下的所有集群。
 * - 过渡期 EMQX 的认证链里还有 HTTP 回调（下面的 verifyMqttLogin、checkMqttAcl），
 *   给还没升级、直接拿 `cya_` 当密码的 agent 用。
 */

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const newToken = (prefix: string) =>
  `${prefix}_${randomBytes(24).toString("base64url")}`;

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// ─── 集群与 agent 凭证 ──────────────────────────────────────────────────────

export type IssuedCredential = {
  environmentId: string;
  type: AgentType;
  /** agent 连接 MQTT 的用户名和密码。密码只在这里返回一次 */
  username: string;
  password: string;
};

/** 登记一个集群并签发 agent 凭证。集群必须先登记，agent 才连得上。 */
export async function createEnvironment(
  input: { id: string; type: AgentType; name?: string },
  operator?: string
): Promise<IssuedCredential> {
  const id = nameSchema.parse(input.id);
  const password = newToken("cya");
  await db.$transaction(async (tx) => {
    // 先取得 ID 的唯一约束，再查删除记录，避免并发删除后同名集群趁空隙重新登记。
    const { count } = await tx.environment.createMany({
      data: [
        {
          id,
          name: input.name ?? id,
          type: toDeployType(input.type),
          credentialHash: hash(password),
          credentialIssuedAt: new Date(),
        },
      ],
      skipDuplicates: true,
    });
    if (!count) {
      throw new EnvironmentExistsError(`集群 ${id} 已存在`);
    }
    // MQTT topic、已发出的 JWT 和个人令牌范围均以集群 ID 区分，不能分配给另一个集群。
    const removed = await tx.configAuditLog.findFirst({
      where: {
        resourceType: "environment",
        resourceId: id,
        operation: ConfigAuditOperation.DELETE,
      },
      select: { id: true },
    });
    if (removed) {
      throw new EnvironmentExistsError(`集群 ${id} 已删除，请使用新的集群 ID`);
    }
  });
  await audit("environment", id, "create", operator);
  return {
    environmentId: id,
    type: input.type,
    username: agentUsername(id),
    password,
  };
}

/** 重新签发凭证：旧凭证立即失效（同时解除吊销）。 */
export async function rotateEnvironmentCredential(
  id: string,
  operator?: string
): Promise<IssuedCredential> {
  const environment = await db.environment.findUnique({ where: { id } });
  if (!environment) {
    throw new EnvironmentNotFoundError(`集群 ${id} 不存在`);
  }
  const password = newToken("cya");
  await db.environment.update({
    where: { id },
    data: {
      credentialHash: hash(password),
      credentialIssuedAt: new Date(),
      revokedAt: null,
    },
  });
  await audit("environment-credential", id, "update", operator);
  return {
    environmentId: id,
    type: fromDeployType(environment.type),
    username: agentUsername(id),
    password,
  };
}

/** 吊销：agent 不能再连接，cyclops 也不再向这个集群下发指令。 */
export async function revokeEnvironment(
  id: string,
  operator?: string
): Promise<void> {
  const environment = await db.environment.findUnique({ where: { id } });
  if (!environment) {
    throw new EnvironmentNotFoundError(`集群 ${id} 不存在`);
  }
  await db.environment.update({
    where: { id },
    data: { credentialHash: null, revokedAt: new Date() },
  });
  await audit("environment-credential", id, "delete", operator);
}

// ─── agent 凭证校验 ─────────────────────────────────────────────────────────

/**
 * 校验 agent 的 `cya_` 凭证，通过时返回集群 id。集群不存在、已吊销、凭证不对都返回 undefined，
 * 不区分原因。换 MQTT token、gateway 校验、过渡期的 EMQX 回调都用这一个。
 */
export async function verifyAgentCredential(input: {
  username?: string;
  password?: string;
}): Promise<string | undefined> {
  const { username, password } = input;
  if (!(username?.startsWith(AGENT_USER_PREFIX) && password)) {
    return;
  }
  const envId = username.slice(AGENT_USER_PREFIX.length);
  const environment = await db.environment.findUnique({
    where: { id: envId },
  });
  if (!environment?.credentialHash || environment.revokedAt) {
    return;
  }
  return safeEqual(hash(password), environment.credentialHash)
    ? envId
    : undefined;
}

// ─── 过渡期的 EMQX HTTP 回调 ────────────────────────────────────────────────

export type MqttLoginResult = { allow: boolean; superuser: boolean };

/** EMQX 认证回调：cyclops 的服务账号，或某个集群的 agent 凭证 */
export async function verifyMqttLogin(input: {
  username?: string;
  password?: string;
}): Promise<MqttLoginResult> {
  const { username, password } = input;
  const deny = { allow: false, superuser: false };
  if (!(username && password)) {
    return deny;
  }

  if (username === env.MQTT_USERNAME) {
    return env.MQTT_PASSWORD && safeEqual(password, env.MQTT_PASSWORD)
      ? { allow: true, superuser: true }
      : deny;
  }

  return (await verifyAgentCredential({ username, password }))
    ? { allow: true, superuser: false }
    : deny;
}

/** EMQX 授权回调：agent 只能订阅自己的指令、发布自己集群的上报 */
export function checkMqttAcl(input: {
  username?: string;
  topic?: string;
  action?: string;
}): boolean {
  const { username, topic, action } = input;
  if (!(username?.startsWith(AGENT_USER_PREFIX) && topic)) {
    return false;
  }
  const envId = username.slice(AGENT_USER_PREFIX.length);
  const topics = createTopics(env.MQTT_TOPIC_ROOT);

  if (action === "subscribe") {
    return topic === topics.cmd(envId);
  }
  if (action === "publish") {
    return [
      topics.presence(envId),
      topics.state(envId, "+"),
      topics.log(envId, "+"),
      topics.result(envId, "+"),
    ].some((filter) => matchTopicFilter(filter, topic));
  }
  return false;
}

// ─── 部署 API token ─────────────────────────────────────────────────────────

export type DeployScope =
  | { kind: "admin" }
  | { kind: "user"; actor: TokenActor };

/** 解析部署 API 的 Bearer token。adminToken 是全局 token（环境变量配置）。 */
export async function resolveDeployScope(
  token: string | null,
  adminToken: string | undefined
): Promise<DeployScope | null> {
  if (!token) {
    return null;
  }
  if (adminToken && safeEqual(token, adminToken)) {
    return { kind: "admin" };
  }
  if (USER_TOKEN_PATTERN.test(token)) {
    const actor = await resolveUserToken(token);
    return actor ? { kind: "user", actor } : null;
  }
  return null;
}
