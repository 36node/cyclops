import {
  logEventSchema,
  parseTopic,
  presenceSchema,
  resultSchema,
  stateEventSchema,
  topics,
} from "@repo/agent-protocol";
import type { MqttConnection } from "@repo/mqtt/connection";

import { getDeployConnection } from "./connection";
import {
  recordDeploymentLog,
  recordDeploymentResult,
  recordTargetState,
} from "./deployment";
import { recordPresence } from "./environment";
import { deliverRequestLog, deliverRequestResult } from "./request";

const LISTENER_WAIT_MS = 2000;

const globalState = globalThis as unknown as {
  __cyclopsDeployListener?: Promise<void>;
};

function parseJson(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return;
  }
}

async function onPresence(payload: string) {
  const presence = presenceSchema.safeParse(parseJson(payload));
  if (presence.success) {
    await recordPresence(presence.data);
  }
}

async function onLog(payload: string) {
  const event = logEventSchema.safeParse(parseJson(payload));
  // 即时请求（日志、describe 等）的输出交给等待的调用方，其余是部署的执行输出，入库
  if (event.success && !deliverRequestLog(event.data)) {
    await recordDeploymentLog(event.data);
  }
}

async function onState(payload: string) {
  const event = stateEventSchema.safeParse(parseJson(payload));
  if (event.success) {
    await recordTargetState(event.data);
  }
}

async function onResult(
  connection: MqttConnection,
  topic: string,
  payload: string
) {
  const result = resultSchema.safeParse(parseJson(payload));
  if (!result.success) {
    return;
  }

  const handled =
    deliverRequestResult(result.data) ||
    ((result.data.action === "deploy" || result.data.action === "uninstall") &&
      (await recordDeploymentResult(result.data)));

  // 结果是 retained 消息：处理完清掉，否则每次重连都会再收到一遍。
  // 不是本实例发起的请求（handled=false）不动它。
  if (handled) {
    await connection.publish(topic, "", { retain: true });
  }
}

async function subscribeAll(): Promise<void> {
  const connection = getDeployConnection();

  await connection.subscribe(topics.allPresence, async (message) => {
    if (message.payload) {
      await onPresence(message.payload);
    }
  });
  await connection.subscribe(topics.allStates, async (message) => {
    if (message.payload) {
      await onState(message.payload);
    }
  });
  await connection.subscribe(topics.allLogs, (message) =>
    onLog(message.payload)
  );
  await connection.subscribe(topics.allResults, async (message) => {
    if (message.payload && parseTopic(message.topic)?.kind === "result") {
      await onResult(connection, message.topic, message.payload);
    }
  });

  console.log("[deploy] MQTT listener started");
}

/**
 * 启动对 agent 的监听（presence、状态上报、日志、结果）。幂等：进程里只订阅一次，
 * 在 instrumentation 里启动，业务入口也可以再调用一次兜底。
 */
export async function ensureDeployListener(): Promise<void> {
  globalState.__cyclopsDeployListener ??= subscribeAll().catch(
    (error: unknown) => {
      globalState.__cyclopsDeployListener = undefined;
      throw error;
    }
  );
  // broker 连不上时订阅会一直等待；最多等一会儿就返回，不让只读请求跟着挂住。
  // 需要下发指令的调用由 assertBrokerConnected 立刻报错。
  await Promise.race([
    globalState.__cyclopsDeployListener,
    new Promise((resolve) => setTimeout(resolve, LISTENER_WAIT_MS)),
  ]);
}
