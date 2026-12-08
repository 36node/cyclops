import { createTopics, type Topics } from "@repo/agent-protocol";
import {
  type MqttToken,
  serviceAcl,
  signAgentMqttToken,
  signMqttToken,
} from "@repo/agent-protocol/mqtt-token";
import { env } from "@repo/config";

import { verifyAgentCredential } from "./access";
import {
  AgentCredentialInvalidError,
  MqttJwtNotConfiguredError,
} from "./errors";

/**
 * MQTT 的 JWT（ADR-0008）：cyclops 给自己签，agent 用 `cya_` 凭证来换。
 * EMQX 用同一个 MQTT_JWT_SECRET 校验，按 token 里的 acl 授权，不再回调 cyclops。
 */

/** 这套 cyclops 用的 topic（前缀来自 MQTT_TOPIC_ROOT） */
export function deployTopics(): Topics {
  return createTopics(env.MQTT_TOPIC_ROOT);
}

export function isMqttJwtConfigured(): boolean {
  return Boolean(env.MQTT_JWT_SECRET);
}

function jwtSecret(): string {
  if (!env.MQTT_JWT_SECRET) {
    throw new MqttJwtNotConfiguredError();
  }
  return env.MQTT_JWT_SECRET;
}

/** cyclops 自己连 broker 用的 token：收发这个前缀下所有集群的 topic */
export function signServiceMqttToken(): MqttToken {
  return signMqttToken({
    secret: jwtSecret(),
    username: env.MQTT_USERNAME,
    acl: serviceAcl(env.MQTT_TOPIC_ROOT),
  });
}

export type AgentMqttToken = MqttToken & {
  /** agent 用这个前缀收发，不用自己配置 */
  topicRoot: string;
};

/** agent 用 `cya_` 凭证换 token。凭证不对、集群不存在或已吊销时抛 AgentCredentialInvalidError */
export async function issueAgentMqttToken(input: {
  username?: string;
  password?: string;
}): Promise<AgentMqttToken> {
  const secret = jwtSecret();
  const envId = await verifyAgentCredential(input);
  if (!envId) {
    throw new AgentCredentialInvalidError();
  }
  return {
    ...signAgentMqttToken({ secret, root: env.MQTT_TOPIC_ROOT, envId }),
    topicRoot: env.MQTT_TOPIC_ROOT,
  };
}
