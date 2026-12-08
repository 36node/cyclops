import { createHmac } from "node:crypto";

import { agentUsername } from "./schema";
import { createTopics } from "./topics";

/**
 * EMQX 的 JWT 认证（ADR-0008）：cyclops 用共享密钥签 HS256，EMQX 校验 `sub` 等于 MQTT 用户名，
 * 按 `acl` claim 授权。只在服务端用（node:crypto），不从包的入口导出。
 */

/** 有效期 25 小时：客户端每 24 小时换一次，留 1 小时给换失败时重试 */
export const MQTT_TOKEN_TTL_SECONDS = 25 * 60 * 60;
/** 剩这么久时换新 token */
export const MQTT_TOKEN_REFRESH_BEFORE_SECONDS = 60 * 60;

export type MqttAclRule = {
  permission: "allow" | "deny";
  action: "publish" | "subscribe" | "all";
  topic: string;
};

/**
 * 最后一条必须是拒绝全部：EMQX 的列表格式 acl 没有隐含的拒绝，没匹配上的 topic
 * 交给 broker 的 no_match 处理，共用的 broker 上它可能是 allow。
 */
const DENY_REST: MqttAclRule = {
  permission: "deny",
  action: "all",
  topic: "#",
};

/** agent：只能订阅自己集群的指令，发布自己集群的上报 */
export function agentAcl(root: string, envId: string): MqttAclRule[] {
  const t = createTopics(root);
  return [
    { permission: "allow", action: "subscribe", topic: t.cmd(envId) },
    ...[
      t.presence(envId),
      t.state(envId, "+"),
      t.log(envId, "+"),
      t.result(envId, "+"),
    ].map(
      (topic): MqttAclRule => ({
        permission: "allow",
        action: "publish",
        topic,
      })
    ),
    DENY_REST,
  ];
}

/** cyclops 自己：收发这个前缀下所有集群的 topic */
export function serviceAcl(root: string): MqttAclRule[] {
  return [
    { permission: "allow", action: "all", topic: createTopics(root).all },
    DENY_REST,
  ];
}

export type MqttToken = {
  token: string;
  /** 剩余有效秒数。客户端按它安排下一次换 token，不依赖本机时钟 */
  expiresIn: number;
};

const base64url = (value: string | Buffer) =>
  Buffer.from(value).toString("base64url");

export function signMqttToken(input: {
  secret: string;
  username: string;
  acl: MqttAclRule[];
  ttlSeconds?: number;
  now?: Date;
}): MqttToken {
  const ttl = input.ttlSeconds ?? MQTT_TOKEN_TTL_SECONDS;
  const iat = Math.floor((input.now ?? new Date()).getTime() / 1000);
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({ sub: input.username, iat, exp: iat + ttl, acl: input.acl })
  );
  const signature = createHmac("sha256", input.secret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return { token: `${header}.${payload}.${signature}`, expiresIn: ttl };
}

export function signAgentMqttToken(input: {
  secret: string;
  root: string;
  envId: string;
  ttlSeconds?: number;
  now?: Date;
}): MqttToken {
  return signMqttToken({
    secret: input.secret,
    username: agentUsername(input.envId),
    acl: agentAcl(input.root, input.envId),
    ttlSeconds: input.ttlSeconds,
    now: input.now,
  });
}
