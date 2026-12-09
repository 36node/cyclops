import { randomBytes } from "node:crypto";
import { join } from "node:path";

import {
  AGENT_FEATURES,
  agentUsername,
  createTopics,
  importSecretPrivateKey,
  openSecret,
  PROTOCOL_VERSION,
  type Presence,
} from "@repo/agent-protocol";
import { MqttConnection } from "@repo/mqtt/connection";

import { createCommandHandler } from "./agent";
import { loadConfig } from "./config";
import { createHelmExecutor } from "./executors/helm";
import { startForwarder } from "./forwarder";
import { type AgentKeyPair, loadOrCreateKeyPair } from "./keypair";
import { resolveMqttAuth } from "./mqtt-auth";
import { createReporter } from "./reporter";
import { createFileStore } from "./store";

const AGENT_VERSION = "0.1.0";
const HEARTBEAT_MS = 30_000;
/** 状态上报的轮询间隔：发现变化的最大延迟 */
const REPORT_MS = 5000;

/** 心跳和退出时的 presence 发布失败不需要处理：broker 的遗嘱消息会兜底 */
function ignoreOffline(error: unknown) {
  console.warn("[agent] presence publish failed:", error);
}

async function main() {
  const config = loadConfig();
  const envId = config.CYCLOPS_ENV_ID;

  const kubeContext = config.KUBERNETES_SERVICE_HOST
    ? undefined
    : config.CYCLOPS_KUBE_CONTEXT;

  // 接收 Secret 用的密钥对。拿不到（比如没有权限）时 agent 照常工作，只是不能接收 Secret
  let keyPair: AgentKeyPair | undefined;
  try {
    keyPair = await loadOrCreateKeyPair({
      kubectlContext: kubeContext ? ["--context", kubeContext] : [],
      namespace: config.POD_NAMESPACE ?? config.CYCLOPS_AGENT_NAMESPACE,
    });
    console.log(`[agent] 公钥指纹 ${keyPair.fingerprint}`);
  } catch (error) {
    console.error(
      "[agent] 没有密钥对，不能接收 Secret:",
      error instanceof Error ? error.message : error
    );
  }
  const privateKey = keyPair
    ? await importSecretPrivateKey(keyPair.privateKey)
    : undefined;

  const executor = createHelmExecutor({
    agentId: config.POD_NAMESPACE ?? config.CYCLOPS_AGENT_NAMESPACE,
    kubeContext,
    plainHttp: config.CYCLOPS_REGISTRY_PLAIN_HTTP,
    registryConfigFile: config.HELM_REGISTRY_CONFIG,
    secretChecksumKey:
      keyPair?.privateKey ?? randomBytes(32).toString("base64"),
  });
  const type = executor.type;

  const store = await createFileStore(
    join(config.CYCLOPS_AGENT_WORKDIR, "results.json")
  );

  const presence = (status: Presence["status"]): string =>
    JSON.stringify({
      protocol: PROTOCOL_VERSION,
      envId,
      status,
      type,
      agentVersion: AGENT_VERSION,
      features: [...AGENT_FEATURES],
      publicKey: keyPair?.publicKey,
      at: new Date().toISOString(),
    } satisfies Presence);

  const username = config.MQTT_USERNAME ?? agentUsername(envId);
  const auth = await resolveMqttAuth({
    brokerUrl: config.MQTT_BROKER_URL,
    cyclopsUrl: config.CYCLOPS_URL,
    username,
    password: config.MQTT_PASSWORD,
  });
  const topics = createTopics(auth.topicRoot);
  console.log(
    `[agent] MQTT 认证：${auth.jwt ? "JWT" : "凭证直连（旧方式）"}，topic 前缀 ${auth.topicRoot}`
  );

  const connection = new MqttConnection({
    url: config.MQTT_BROKER_URL,
    username,
    getPassword: auth.getPassword,
    // 固定的 clientId：重连时接上原来的会话（持久会话，见 MqttConnection）
    clientId: `${auth.topicRoot}-agent-${envId}`,
    will: {
      topic: topics.presence(envId),
      payload: presence("offline"),
      retain: true,
    },
    onConnect: async () => {
      console.log(`[agent] connected, env=${envId} type=${type}`);
      await connection.publish(topics.presence(envId), presence("online"), {
        retain: true,
      });
    },
  });

  const publish = (
    topic: string,
    payload: string,
    options?: { retain?: boolean; expirySeconds?: number }
  ) => connection.publish(topic, payload, options);

  const reporter = createReporter({ envId, topics, executor, publish });
  const handle = createCommandHandler({
    envId,
    topics,
    executor,
    store,
    publish,
    protectedNamespaces: [
      ...config.CYCLOPS_PROTECTED_NAMESPACES.split(","),
      config.POD_NAMESPACE ?? "",
    ]
      .map((namespace) => namespace.trim())
      .filter(Boolean),
    openSecret: privateKey
      ? (context, sealed) => openSecret(privateKey, context, sealed)
      : undefined,
    onChanged: () => {
      reporter.run();
    },
  });

  await connection.subscribe(topics.cmd(envId), (message) =>
    handle(message.payload)
  );

  const heartbeat = setInterval(() => {
    if (connection.connected) {
      connection
        .publish(topics.presence(envId), presence("online"), { retain: true })
        .catch(ignoreOffline);
    }
  }, HEARTBEAT_MS);

  const reporting = setInterval(() => {
    if (connection.connected) {
      reporter.run();
    }
  }, REPORT_MS);

  const forwarder = config.CYCLOPS_GATEWAY_URL
    ? startForwarder({
        gatewayUrl: config.CYCLOPS_GATEWAY_URL,
        username,
        password: config.MQTT_PASSWORD,
        host: config.CYCLOPS_FORWARD_HOST,
        port: config.CYCLOPS_FORWARD_PORT,
      })
    : undefined;

  const shutdown = async () => {
    forwarder?.close();
    clearInterval(heartbeat);
    clearInterval(reporting);
    // 正常退出不会触发遗嘱消息，主动标记离线
    await connection
      .publish(topics.presence(envId), presence("offline"), { retain: true })
      .catch(ignoreOffline);
    await connection.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error: unknown) => {
  console.error("[agent] fatal:", error);
  process.exit(1);
});
