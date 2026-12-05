/**
 * e2e 用的最小 cyclops 侧客户端：直接通过 MQTT 和 agent 交互，不经过 cyclops-web。
 *
 *   tsx scripts/e2e-client.ts presence <envId> <online|offline> [timeoutSeconds]
 *   tsx scripts/e2e-client.ts send <envId> <action> <target.json | command.json>
 *   tsx scripts/e2e-client.ts probe <pub|sub> <topic> <username> <password>
 *     用指定账号收 / 发一条消息，输出 delivered 或 blocked（验证 ACL）
 *     command.json 形如 { "target": {...}, "service": "web" }，用于 logs / restart 等带参数的指令
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  type Command,
  type LogEvent,
  PROTOCOL_VERSION,
  type Presence,
  type Result,
  topics,
} from "@repo/agent-protocol";
import { MqttConnection } from "@repo/mqtt/connection";

const [, , mode, envId, ...rest] = process.argv;

function connect(): MqttConnection {
  return new MqttConnection({
    url: process.env.MQTT_BROKER_URL ?? "mqtt://localhost:1883",
    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,
    clientId: `cyclops-e2e-${randomUUID().slice(0, 8)}`,
  });
}

function timeout(seconds: number, what: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(
      () => reject(new Error(`超时（${seconds}s）: ${what}`)),
      seconds * 1000
    );
  });
}

async function waitPresence(expected: string, seconds: number) {
  const connection = connect();
  const seen = new Promise<void>((resolve) => {
    connection.subscribe(topics.presence(envId ?? ""), (message) => {
      if (!message.payload) {
        return;
      }
      const presence = JSON.parse(message.payload) as Presence;
      if (presence.status === expected) {
        resolve();
      }
    });
  });
  await Promise.race([seen, timeout(seconds, `${envId} presence=${expected}`)]);
  await connection.close();
}

async function send(action: string, targetFile: string) {
  const connection = connect();
  const requestId = `e2e_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const env = envId ?? "";

  const done = new Promise<Result>((resolve) => {
    connection.subscribe(topics.result(env, requestId), (message) => {
      if (message.payload) {
        resolve(JSON.parse(message.payload) as Result);
      }
    });
  });
  await connection.subscribe(topics.log(env, requestId), (message) => {
    console.error(`  | ${(JSON.parse(message.payload) as LogEvent).line}`);
  });

  const body = JSON.parse(readFileSync(targetFile, "utf8")) as Record<
    string,
    unknown
  >;
  const command = {
    protocol: PROTOCOL_VERSION,
    requestId,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 120_000).toISOString(),
    action,
    // 文件可以只是目标，也可以是 { target, ...指令的其他字段 }
    ...("target" in body ? body : { target: body }),
  } as Command;
  await connection.publish(topics.cmd(env), JSON.stringify(command), {
    expirySeconds: 120,
  });

  const result = await Promise.race([done, timeout(180, `${action} 结果`)]);
  // 和 cyclops-web 一样，处理完清掉 retained 结果
  await connection.publish(topics.result(env, requestId), "", { retain: true });
  await connection.close();

  console.log(JSON.stringify(result));
  if (result.status !== "succeeded") {
    process.exit(1);
  }
}

function connectAs(username: string, password: string): MqttConnection {
  return new MqttConnection({
    url: process.env.MQTT_BROKER_URL ?? "mqtt://localhost:1883",
    username,
    password,
    clientId: `cyclops-e2e-${randomUUID().slice(0, 8)}`,
  });
}

/** 被 ACL 拒绝时发布 / 订阅会报错，这正是要验证的情况，结果由是否收到消息判断 */
function ignoreDenied() {
  return;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 用指定账号发布（pub）或订阅（sub）一个 topic，再用服务账号验证消息有没有真的通过。
 * 输出 delivered 或 blocked，用来验证 broker 的 ACL。
 */
async function probe(
  direction: string,
  topic: string,
  username: string,
  password: string
) {
  const marker = `probe-${randomUUID()}`;
  const admin = connect();
  const subject = connectAs(username, password);
  let delivered = false;
  const onMessage = (message: { payload: string }) => {
    if (message.payload === marker) {
      delivered = true;
    }
  };

  if (direction === "pub") {
    await admin.subscribe(topic, onMessage);
    await subject.publish(topic, marker).catch(ignoreDenied);
  } else {
    await subject.subscribe(topic, onMessage).catch(ignoreDenied);
    await admin.publish(topic, marker);
  }
  await sleep(2000);
  await Promise.all([admin.close(), subject.close()]);
  console.log(delivered ? "delivered" : "blocked");
}

async function main() {
  if (mode === "presence" && envId && rest[0]) {
    await waitPresence(rest[0], Number(rest[1] ?? 60));
  } else if (mode === "send" && envId && rest[0] && rest[1]) {
    await send(rest[0], rest[1]);
  } else if (mode === "probe" && envId && rest[0] && rest[1] && rest[2]) {
    // 这里 envId 位置上是方向：pub | sub
    await probe(envId, rest[0], rest[1], rest[2]);
  } else {
    console.error("用法见文件头注释");
    process.exit(2);
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
