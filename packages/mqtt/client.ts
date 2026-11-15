import { env } from "@repo/config";
import mqtt, { type MqttClient } from "mqtt";

import type { MqttPublishOptions, MqttSubscribeHandler } from "./types";

let clientSingleton: MqttClient | undefined;

function getMqttClient(): MqttClient {
  if (!clientSingleton?.connected) {
    clientSingleton = mqtt.connect(env.MQTT_BROKER_URL, {
      username: env.MQTT_USERNAME,
      password: env.MQTT_PASSWORD,
      clientId:
        env.MQTT_CLIENT_ID ??
        `cyclops_${Math.random().toString(16).slice(2, 10)}`,
      clean: true,
      reconnectPeriod: 5000,
      connectTimeout: 10_000,
    });

    clientSingleton.on("error", (error) => {
      console.error("[mqtt] client error", error);
    });

    clientSingleton.on("connect", () => {
      console.log("[mqtt] connected to broker:", env.MQTT_BROKER_URL);
    });

    clientSingleton.on("reconnect", () => {
      console.log("[mqtt] reconnecting...");
    });
  }
  return clientSingleton;
}

/**
 * 按 MQTT 规范匹配 topic：
 *  - `+` 匹配单层（不含 `/`）
 *  - `#` 匹配剩余所有层（只能出现在末尾）
 */
function matchTopic(pattern: string, topic: string): boolean {
  const patternParts = pattern.split("/");
  const topicParts = topic.split("/");

  for (let i = 0; i < patternParts.length; i++) {
    const p = patternParts[i];
    if (p === "#") {
      return true;
    }
    if (i >= topicParts.length) {
      return false;
    }
    if (p !== "+" && p !== topicParts[i]) {
      return false;
    }
  }

  return patternParts.length === topicParts.length;
}

export async function subscribe(
  topics: string | string[],
  handler: MqttSubscribeHandler
): Promise<void> {
  const client = getMqttClient();

  await new Promise<void>((resolve, reject) => {
    client.subscribe(topics, { qos: 1 }, (err) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });

  // MQTT 通配符匹配：+ 匹配单层，# 匹配剩余所有层
  client.on("message", (topic, payload) => {
    const topicList = Array.isArray(topics) ? topics : [topics];
    const matchedPattern = topicList.find((pattern) =>
      matchTopic(pattern, topic)
    );
    if (matchedPattern === undefined) {
      return;
    }

    handler?.({
      topic,
      matchedPattern,
      payload: payload.toString(),
      receivedAt: new Date(),
    });
  });
}

export async function publish(
  topic: string,
  payload: string,
  options: MqttPublishOptions = {}
): Promise<void> {
  const client = getMqttClient();

  await new Promise<void>((resolve, reject) => {
    client.publish(
      topic,
      payload,
      { qos: options.qos ?? 0, retain: options.retain ?? false },
      (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      }
    );
  });
}

export function closeMqttClient(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (!clientSingleton) {
      resolve();
      return;
    }
    clientSingleton.end(false, {}, () => {
      clientSingleton = undefined;
      resolve();
    });
  });
}
