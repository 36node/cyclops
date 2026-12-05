import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

import { topics } from "@repo/agent-protocol";
import { env } from "@repo/config";
import { MqttConnection } from "@repo/mqtt/connection";

import { BrokerUnavailableError } from "./errors";

/**
 * cyclops 侧的常驻 MQTT 连接。挂在 globalThis 上：Next.js dev 模式下
 * instrumentation 和 route handler 可能是不同的模块实例，不能各建一个连接。
 */
const globalState = globalThis as unknown as {
  __cyclopsDeployMqtt?: MqttConnection;
};

export function getDeployConnection(): MqttConnection {
  globalState.__cyclopsDeployMqtt ??= new MqttConnection({
    url: env.MQTT_BROKER_URL,
    username: env.MQTT_USERNAME,
    password: env.MQTT_PASSWORD,
    clientId: `cyclops-web-${hostname()}-${randomUUID().slice(0, 8)}`,
  });
  return globalState.__cyclopsDeployMqtt;
}

/** broker 没连上时立刻报错：mqtt.js 会把消息排队到连上为止，调用方会一直挂着 */
export function assertBrokerConnected(): void {
  if (!getDeployConnection().connected) {
    throw new BrokerUnavailableError();
  }
}

export async function publishCommand(
  envId: string,
  command: unknown,
  expirySeconds: number
): Promise<void> {
  assertBrokerConnected();
  await getDeployConnection().publish(
    topics.cmd(envId),
    JSON.stringify(command),
    { expirySeconds }
  );
}
