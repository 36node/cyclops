import {
  logEventSchema,
  type ParsedTopic,
  presenceSchema,
  resultSchema,
  stateEventSchema,
} from "@repo/agent-protocol";
import { db } from "@repo/db";
import type { MqttConnection } from "@repo/mqtt/connection";

import { syncPendingRegistry } from "./account-registry";
import { recordAppCleanupResult } from "./app-cleanup";
import { getDeployConnection } from "./connection";
import {
  recordDeploymentLog,
  recordDeploymentResult,
  recordTargetState,
} from "./deployment";
import { recordPresence } from "./environment";
import { deployTopics } from "./mqtt-token";
import { deliverRequestLog, deliverRequestResult } from "./request";
import { reconcileMissingStates } from "./state-reconcile";

const LISTENER_WAIT_MS = 2000;
/** 集群是否可用（登记了、没吊销）缓存多久：状态上报每几秒一次，不必每条都查库 */
const ACTIVE_CACHE_MS = 10_000;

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

const activeCache = new Map<string, { active: boolean; at: number }>();

/**
 * 吊销后 agent 手里的 token 最多还能用 25 小时（ADR-0008），这期间它的上报一律丢弃。
 * presence 在 recordPresence 里已经按 revokedAt 过滤。
 */
async function isActiveEnvironment(envId: string): Promise<boolean> {
  const cached = activeCache.get(envId);
  if (cached && Date.now() - cached.at < ACTIVE_CACHE_MS) {
    return cached.active;
  }
  const environment = await db.environment.findUnique({
    where: { id: envId },
    select: { revokedAt: true },
  });
  const active = Boolean(environment) && environment?.revokedAt === null;
  activeCache.set(envId, { active, at: Date.now() });
  return active;
}

/** 发送方的集群 id：topic 是这一类、集群可用时返回。broker 保证 agent 只能发到自己集群的 topic */
async function activeSender(
  topic: ParsedTopic | undefined,
  kind: ParsedTopic["kind"]
): Promise<string | undefined> {
  if (topic?.kind === kind && (await isActiveEnvironment(topic.envId))) {
    return topic.envId;
  }
}

async function onPresence(payload: string) {
  const presence = presenceSchema.safeParse(parseJson(payload));
  if (presence.success) {
    await recordPresence(presence.data);
    if (presence.data.status === "online") {
      reconcileMissingStates(presence.data.envId).catch(() => {
        /* 下一次心跳重试，不阻塞结果订阅。 */
      });
      syncPendingRegistry(presence.data.envId).catch(() => {
        /* 下次心跳重试；不要阻塞 MQTT 结果接收。 */
      });
    }
  }
}

async function onLog(topic: ParsedTopic | undefined, payload: string) {
  const event = logEventSchema.safeParse(parseJson(payload));
  if (!(event.success && (await activeSender(topic, "log")))) {
    return;
  }
  // 即时请求（日志、describe 等）的输出交给等待的调用方，其余是部署的执行输出，入库
  if (!deliverRequestLog(event.data)) {
    await recordDeploymentLog(event.data);
  }
}

async function onState(topic: ParsedTopic | undefined, payload: string) {
  const event = stateEventSchema.safeParse(parseJson(payload));
  // broker 不检查消息体，消息体里的集群 id 也要是发送方自己
  if (
    event.success &&
    (await activeSender(topic, "state")) === event.data.envId
  ) {
    await recordTargetState(event.data);
  }
}

async function onResult(
  connection: MqttConnection,
  topic: string,
  payload: string
) {
  const result = resultSchema.safeParse(parseJson(payload));
  if (
    !(
      result.success &&
      (await activeSender(deployTopics().parse(topic), "result"))
    )
  ) {
    return;
  }

  const sender = await activeSender(deployTopics().parse(topic), "result");
  const handled =
    (sender ? await recordAppCleanupResult(sender, result.data) : false) ||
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
  const topics = deployTopics();

  await connection.subscribe(topics.allPresence, async (message) => {
    if (message.payload) {
      await onPresence(message.payload);
    }
  });
  await connection.subscribe(topics.allStates, async (message) => {
    if (message.payload) {
      await onState(topics.parse(message.topic), message.payload);
    }
  });
  await connection.subscribe(topics.allLogs, (message) =>
    onLog(topics.parse(message.topic), message.payload)
  );
  await connection.subscribe(topics.allResults, async (message) => {
    if (message.payload) {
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
