/**
 * cyclops ↔ agent 的 MQTT topic 约定（ADR-0002 第 6 条）。
 *
 *   cyclops/env/<envId>/presence            agent 在线状态，retained，离线由遗嘱消息发布
 *   cyclops/env/<envId>/cmd                 cyclops → agent 指令
 *   cyclops/env/<envId>/log/<requestId>     agent → cyclops 执行输出
 *   cyclops/env/<envId>/result/<requestId>  agent → cyclops 最终结果，retained，cyclops 处理后清除
 *   cyclops/env/<envId>/state/<targetKey>   agent → cyclops 目标的工作负载快照，agent 主动定期上报，retained
 */

const ROOT = "cyclops/env";

export const topics = {
  presence: (envId: string) => `${ROOT}/${envId}/presence`,
  cmd: (envId: string) => `${ROOT}/${envId}/cmd`,
  log: (envId: string, requestId: string) =>
    `${ROOT}/${envId}/log/${requestId}`,
  result: (envId: string, requestId: string) =>
    `${ROOT}/${envId}/result/${requestId}`,
  state: (envId: string, key: string) => `${ROOT}/${envId}/state/${key}`,
  allStates: `${ROOT}/+/state/+`,
  allPresence: `${ROOT}/+/presence`,
  allLogs: `${ROOT}/+/log/+`,
  allResults: `${ROOT}/+/result/+`,
} as const;

export type ParsedTopic =
  | { kind: "presence"; envId: string }
  | { kind: "cmd"; envId: string }
  | { kind: "log"; envId: string; requestId: string }
  | { kind: "result"; envId: string; requestId: string };

export function parseTopic(topic: string): ParsedTopic | undefined {
  const parts = topic.split("/");
  if (parts[0] !== "cyclops" || parts[1] !== "env") {
    return;
  }
  const [, , envId, kind, requestId] = parts;
  if (!envId) {
    return;
  }
  if ((kind === "presence" || kind === "cmd") && parts.length === 4) {
    return { kind, envId };
  }
  if (
    (kind === "log" || kind === "result") &&
    requestId &&
    parts.length === 5
  ) {
    return { kind, envId, requestId };
  }
}
