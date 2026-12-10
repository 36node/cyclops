import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import {
  AGENT_USER_PREFIX,
  type AgentType,
  agentUsername,
  createTopics,
  nameSchema,
} from "@repo/agent-protocol";
import { env } from "@repo/config";
import { db } from "@repo/db";
import { matchTopicFilter } from "@repo/mqtt/connection";

import { audit } from "./audit";
import { fromDeployType, toDeployType } from "./environment";
import {
  AppTokenInvalidError,
  DeployForbiddenError,
  EnvironmentExistsError,
  EnvironmentNotFoundError,
} from "./errors";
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
  if (await db.environment.findUnique({ where: { id } })) {
    throw new EnvironmentExistsError(`集群 ${id} 已存在`);
  }
  const password = newToken("cya");
  await db.environment.create({
    data: {
      id,
      name: input.name ?? id,
      type: toDeployType(input.type),
      credentialHash: hash(password),
      credentialIssuedAt: new Date(),
    },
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

/**
 * admin：全局 token，什么都能做；
 * app：只能发布这一个应用，并且只能在 clusters 里的集群上部署和操作它。
 * 集群是应用仓库在自己的 workflow 里指定的，所以 token 上的这个列表是唯一的限制（ADR-0003）。
 */
export type DeployScope =
  | { kind: "admin" }
  | { kind: "app"; appId: string; clusters: string[] }
  /** 个人令牌：只能用按名称创建 / 部署应用的接口（docs/plans/2026-12-07-ci-deploy-ui-apps.md） */
  | { kind: "user"; actor: TokenActor };

export async function issueAppToken(
  appId: string,
  clusters: string[],
  operator?: string
): Promise<string> {
  const id = nameSchema.parse(appId);
  const allowed = [...new Set(clusters.map((item) => nameSchema.parse(item)))];
  if (allowed.length === 0) {
    throw new AppTokenInvalidError("至少要选一个允许部署的集群");
  }
  const known = await db.environment.findMany({
    where: { id: { in: allowed } },
    select: { id: true },
  });
  const missing = allowed.filter(
    (item) => !known.some((environment) => environment.id === item)
  );
  if (missing.length > 0) {
    throw new EnvironmentNotFoundError(`集群 ${missing.join("、")} 不存在`);
  }
  const token = newToken(`cyt_${id}`);
  const data = {
    tokenHash: hash(token),
    clusters: allowed,
    createdBy: operator,
    createdAt: new Date(),
  };
  await db.appToken.upsert({
    where: { appId: id },
    create: { appId: id, ...data },
    update: data,
  });
  await audit("app-token", id, "update", operator);
  return token;
}

export async function revokeAppToken(
  appId: string,
  operator?: string
): Promise<void> {
  await db.appToken.deleteMany({ where: { appId } });
  await audit("app-token", appId, "delete", operator);
}

export type AppTokenSummary = {
  appId: string;
  clusters: string[];
  createdBy: string | null;
  createdAt: string;
};

export async function listAppTokens(): Promise<AppTokenSummary[]> {
  const tokens = await db.appToken.findMany({ orderBy: { appId: "asc" } });
  return tokens.map((token) => ({
    appId: token.appId,
    clusters: token.clusters,
    createdBy: token.createdBy,
    createdAt: token.createdAt.toISOString(),
  }));
}

const APP_TOKEN_PATTERN = /^cyt_([a-z0-9-]+)_[A-Za-z0-9_-]+$/;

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
  const appId = token.match(APP_TOKEN_PATTERN)?.[1];
  if (!appId) {
    return null;
  }
  const record = await db.appToken.findUnique({ where: { appId } });
  return record && safeEqual(hash(token), record.tokenHash)
    ? { kind: "app", appId, clusters: record.clusters }
    : null;
}

/**
 * 应用 token 只能碰自己的应用；appId 为空表示这个操作只有 admin 能做。
 * 针对某个集群的操作（部署、卸载、服务操作、变量、日志）要带上 environmentId：
 * 不在 token 允许的集群里就拒绝。发布版本不针对集群，不用带。
 */
export function assertScope(
  scope: DeployScope,
  appId?: string,
  environmentId?: string
): void {
  if (scope.kind === "admin") {
    return;
  }
  if (scope.kind === "user") {
    throw new DeployForbiddenError(
      "个人令牌不能调这个接口：它只能按「集群 + 命名空间 + 名称」部署应用（cyclops apply）和管理 Secret（cyclops secret，不带 --profile）"
    );
  }
  if (!appId || scope.appId !== appId) {
    throw new DeployForbiddenError();
  }
  if (environmentId && !scope.clusters.includes(environmentId)) {
    throw new DeployForbiddenError(
      `这个 token 不能操作集群 ${environmentId} 上的应用`
    );
  }
}
