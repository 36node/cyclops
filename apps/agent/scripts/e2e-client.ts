/**
 * e2e 用的最小 cyclops 侧客户端：直接通过 MQTT 和 agent 交互，不经过 cyclops-web。
 * 和 cyclops-web 一样用 MQTT_JWT_SECRET 给自己签 token，topic 前缀取 MQTT_TOPIC_ROOT（都从 .env 读）。
 *
 *   tsx scripts/e2e-client.ts presence <envId> <online|offline> [timeoutSeconds]
 *   tsx scripts/e2e-client.ts send <envId> <action> <target.json | command.json>
 *     command.json 形如 { "target": {...}, "service": "web" }，用于 logs / restart 等带参数的指令
 *   tsx scripts/e2e-client.ts probe <pub|sub> <topic> <username> <password>
 *     用指定账号收 / 发一条消息，输出 delivered 或 blocked（验证 ACL）
 *   tsx scripts/e2e-client.ts login <username> <password>
 *     能不能连上 broker，输出 connected 或 rejected
 *   tsx scripts/e2e-client.ts expire <envId> <seconds>
 *     用一个很快过期的 agent token 连上，到期后输出 disconnected 或 still-connected
 *   tsx scripts/e2e-client.ts dump <filter>
 *     以 cyclops 的身份旁听，每条消息输出一行 "<topic> <payload>"，直到被结束
 *
 * agent 的密码是 cya_ 凭证时，先到 CYCLOPS_URL 换 token 再连（和 agent 一样）；
 * 换不到（凭证无效、已吊销）就直接拿凭证连，broker 会拒绝。
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  type Command,
  createTopics,
  type LogEvent,
  PROTOCOL_VERSION,
  type Presence,
  type Result,
} from "@repo/agent-protocol";
import {
  serviceAcl,
  signAgentMqttToken,
  signMqttToken,
} from "@repo/agent-protocol/mqtt-token";
import { MqttConnection } from "@repo/mqtt/connection";

import { MqttCredentialRejectedError, resolveMqttAuth } from "../src/mqtt-auth";

const [, , mode, envId, ...rest] = process.argv;

const BROKER_URL = process.env.MQTT_BROKER_URL ?? "ws://localhost:8083/mqtt";
const ROOT = process.env.MQTT_TOPIC_ROOT ?? "cyclops";
const topics = createTopics(ROOT);

function jwtSecret(): string {
  const secret = process.env.MQTT_JWT_SECRET;
  if (!secret) {
    throw new Error("没有 MQTT_JWT_SECRET（.env）");
  }
  return secret;
}

const newClientId = () => `${ROOT}-e2e-${randomUUID().slice(0, 8)}`;

/**
 * 以 cyclops 的身份连接：收发这个前缀下所有集群的 topic。
 * 传 topic 时只允许收发这一个（probe 用来旁听任意 topic，包括别的前缀）
 */
function connect(topic?: string): MqttConnection {
  const username = process.env.MQTT_USERNAME ?? "cyclops";
  const { token } = signMqttToken({
    secret: jwtSecret(),
    username,
    acl: topic
      ? [
          { permission: "allow", action: "all", topic },
          { permission: "deny", action: "all", topic: "#" },
        ]
      : serviceAcl(ROOT),
  });
  return new MqttConnection({
    url: BROKER_URL,
    username,
    password: token,
    clientId: newClientId(),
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

/** cya_ 凭证先换 token；换不到就原样当密码（用来验证 broker 拒绝） */
async function passwordFor(
  username: string,
  password: string
): Promise<string> {
  if (!password.startsWith("cya_")) {
    return password;
  }
  try {
    const auth = await resolveMqttAuth({
      brokerUrl: BROKER_URL,
      cyclopsUrl: process.env.CYCLOPS_URL,
      username,
      password,
      log: ignoreDenied,
    });
    return (await auth.getPassword()).password;
  } catch (error) {
    if (error instanceof MqttCredentialRejectedError) {
      return password;
    }
    throw error;
  }
}

async function connectAs(
  username: string,
  password: string
): Promise<MqttConnection> {
  return new MqttConnection({
    url: BROKER_URL,
    username,
    password: await passwordFor(username, password),
    clientId: newClientId(),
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
  // 旁听方只能收发被探测的这一个 topic，不受前缀限制，所以「blocked」确实是被测对象被拒绝
  const admin = connect(topic);
  const subject = await connectAs(username, password);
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

/** 等到连上或者超时，返回是否连上 */
async function waitConnected(
  connection: MqttConnection,
  seconds: number
): Promise<boolean> {
  for (let waited = 0; waited < seconds * 10; waited++) {
    if (connection.connected) {
      return true;
    }
    await sleep(100);
  }
  return false;
}

async function login(username: string, password: string) {
  const connection = await connectAs(username, password);
  const connected = await waitConnected(connection, 5);
  await connection.close();
  console.log(connected ? "connected" : "rejected");
}

/** 签一个 seconds 秒后过期的 agent token，验证 broker 在到期时断开连接 */
async function expire(env: string, seconds: number) {
  const { token } = signAgentMqttToken({
    secret: jwtSecret(),
    root: ROOT,
    envId: env,
    ttlSeconds: seconds,
  });
  const connection = new MqttConnection({
    url: BROKER_URL,
    username: `agent:${env}`,
    password: token,
    clientId: newClientId(),
  });
  if (!(await waitConnected(connection, 5))) {
    throw new Error("短有效期的 token 一开始就没连上");
  }
  await sleep((seconds + 3) * 1000);
  const connected = connection.connected;
  await connection.close();
  console.log(connected ? "still-connected" : "disconnected");
}

async function dump(filter: string) {
  const connection = connect();
  await connection.subscribe(filter, (message) => {
    console.log(`${message.topic} ${message.payload}`);
  });
  if (!(await waitConnected(connection, 10))) {
    throw new Error("旁听连不上 broker");
  }
  // 订阅被拒绝时 MqttConnection 只打日志，这里等一下让错误先输出，脚本据此判断
  await sleep(500);
  console.log("# subscribed");
  // 一直旁听，直到进程被结束
  await new Promise(ignoreDenied);
}

async function main() {
  if (mode === "presence" && envId && rest[0]) {
    await waitPresence(rest[0], Number(rest[1] ?? 60));
  } else if (mode === "send" && envId && rest[0] && rest[1]) {
    await send(rest[0], rest[1]);
  } else if (mode === "probe" && envId && rest[0] && rest[1] && rest[2]) {
    // 这里 envId 位置上是方向：pub | sub
    await probe(envId, rest[0], rest[1], rest[2]);
  } else if (mode === "login" && envId && rest[0]) {
    // 这里 envId 位置上是用户名
    await login(envId, rest[0]);
  } else if (mode === "expire" && envId && rest[0]) {
    await expire(envId, Number(rest[0]));
  } else if (mode === "dump" && envId) {
    // 这里 envId 位置上是 topic filter
    await dump(envId);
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
