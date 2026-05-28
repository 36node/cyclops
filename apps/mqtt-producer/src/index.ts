import type { MqttPublishOptions } from "@repo/services/mqtt";
import { closeMqttClient, publish } from "@repo/services/mqtt";

import "dotenv/config";

const MQTT_TOPIC = process.env.MQTT_TOPIC;
const MQTT_PAYLOAD =
  process.env.MQTT_PAYLOAD ?? '{"msg":"It\'s cyclops heartbeat msg"}';
const MQTT_QOS = process.env.MQTT_QOS ?? "0";
const MQTT_RETAIN = process.env.MQTT_RETAIN ?? "false";
const MQTT_INTERVAL_MS = Number(process.env.MQTT_INTERVAL_MS ?? "1000");

const NAMESPACE = process.env.KUBE_NAMESPACE ?? "cyclops";
const SERVICE = process.env.KUBE_SERVICE ?? "mqtt-producer";
const INSTANCE = process.env.KUBE_INSTANCE ?? "instance-1";

async function main() {
  const options: MqttPublishOptions = {
    qos: Number(MQTT_QOS) as 0 | 1 | 2,
    retain: MQTT_RETAIN === "true",
  };

  const topic =
    MQTT_TOPIC ?? `cyclops-test/heartbeat/${NAMESPACE}/${SERVICE}/${INSTANCE}`;

  console.log(
    `[mqtt-producer] publishing to "${topic}" every ${MQTT_INTERVAL_MS}ms in namespace "${NAMESPACE}", service "${SERVICE}", instance "${INSTANCE}"`
  );

  const sendOnce = async () => {
    try {
      const raw = JSON.parse(MQTT_PAYLOAD);
      const payload =
        typeof raw === "object" && raw !== null
          ? JSON.stringify({
              traceId: crypto.randomUUID(),
              type: "heartbeat",
              producedAt: new Date().toISOString(),
              producer: {
                namespace: NAMESPACE,
                service: SERVICE,
                instance: INSTANCE,
              },
              ...raw,
            })
          : MQTT_PAYLOAD;

      await publish(topic, payload, options);
      console.log(
        `[mqtt-producer] published to "${topic}" at ${new Date().toISOString()}:`,
        payload
      );
    } catch (err) {
      console.error("[mqtt-producer] publish error:", err);
    }
  };

  await sendOnce();
  const timer = setInterval(sendOnce, MQTT_INTERVAL_MS);

  const shutdown = async () => {
    clearInterval(timer);
    await closeMqttClient();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[mqtt-producer] fatal error:", err);
  process.exit(1);
});
