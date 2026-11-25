import { join } from "node:path";

import { PROTOCOL_VERSION, type Presence, topics } from "@repo/agent-protocol";
import { MqttConnection } from "@repo/mqtt/connection";

import { createCommandHandler } from "./agent";
import { loadConfig } from "./config";
import { createComposeExecutor } from "./executors/compose";
import { createHelmExecutor } from "./executors/helm";
import { createFileStore } from "./store";

const AGENT_VERSION = "0.1.0";
const HEARTBEAT_MS = 30_000;

/** 心跳和退出时的 presence 发布失败不需要处理：broker 的遗嘱消息会兜底 */
function ignoreOffline(error: unknown) {
  console.warn("[agent] presence publish failed:", error);
}

async function main() {
  const config = loadConfig();
  const envId = config.CYCLOPS_ENV_ID;
  const type = config.CYCLOPS_AGENT_MODE;

  const executor =
    type === "helm"
      ? createHelmExecutor({
          kubeContext: config.KUBERNETES_SERVICE_HOST
            ? undefined
            : config.CYCLOPS_KUBE_CONTEXT,
          plainHttp: config.CYCLOPS_REGISTRY_PLAIN_HTTP,
        })
      : createComposeExecutor({ workdir: config.CYCLOPS_AGENT_WORKDIR });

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
      at: new Date().toISOString(),
    } satisfies Presence);

  const connection = new MqttConnection({
    url: config.MQTT_BROKER_URL,
    username: config.MQTT_USERNAME,
    password: config.MQTT_PASSWORD,
    clientId: `cyclops-agent-${envId}`,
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

  const handle = createCommandHandler({
    envId,
    executor,
    store,
    publish: (topic, payload, options) =>
      connection.publish(topic, payload, options),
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

  const shutdown = async () => {
    clearInterval(heartbeat);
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
