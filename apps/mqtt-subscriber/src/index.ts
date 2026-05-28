import "dotenv/config";

import { lokiPush } from "@repo/services/loki";
import { subscribe } from "@repo/services/mqtt";

const NAMESPACE = process.env.KUBE_NAMESPACE ?? "cyclops";
const SERVICE = process.env.KUBE_SERVICE ?? "mqtt-subcriber";
const topics = (process.env.MQTT_TOPICS ?? "")
  .split(";")
  .map((t) => t.trim())
  .filter(Boolean);

if (topics.length === 0) {
  console.error("[mqtt-subscriber] MQTT_TOPICS is empty, exiting");
  process.exit(1);
}

function toNanoseconds(date: Date): string {
  return `${date.getTime()}000000`;
}

async function main() {
  console.log("[mqtt-subscriber] subscribing to topics:", topics);

  await subscribe(topics, async (message) => {
    console.log(
      `[mqtt-subscriber] received message on "${message.topic}":`,
      message.payload
    );

    try {
      const raw = JSON.parse(message.payload);
      const data = {
        id: crypto.randomUUID(),
        source: message.topic,
        collectedAt: message.receivedAt.toISOString(),
        data: raw,
      };
      await lokiPush([
        {
          stream: {
            namespace: NAMESPACE,
            app: SERVICE,
            level: "info",
            topic: message.matchedPattern,
          },
          values: [[toNanoseconds(message.receivedAt), JSON.stringify(data)]],
        },
      ]);
    } catch (err) {
      console.error("[mqtt-subscriber] failed to push to loki:", err);
    }
  });

  console.log("[mqtt-subscriber] listening for messages...");
}

main().catch((err) => {
  console.error("[mqtt-subscriber] fatal error:", err);
  process.exit(1);
});
