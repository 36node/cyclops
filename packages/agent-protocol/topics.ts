/**
 * cyclops ↔ agent 的 MQTT topic 约定（ADR-0002 第 6 条、ADR-0008）。<root> 默认是 cyclops，
 * 本机每个 worktree 用自己的前缀，共用一个 broker 也不会串。
 *
 *   <root>/env/<envId>/presence            agent 在线状态，retained，离线由遗嘱消息发布
 *   <root>/env/<envId>/cmd                 cyclops → agent 指令
 *   <root>/env/<envId>/log/<requestId>     agent → cyclops 执行输出
 *   <root>/env/<envId>/result/<requestId>  agent → cyclops 最终结果，retained，cyclops 处理后清除
 *   <root>/env/<envId>/state/<targetKey>   agent → cyclops 目标的工作负载快照，agent 主动定期上报，retained
 */

export const DEFAULT_TOPIC_ROOT = "cyclops";

export type ParsedTopic =
  | { kind: "presence"; envId: string }
  | { kind: "cmd"; envId: string }
  | { kind: "log"; envId: string; requestId: string }
  | { kind: "result"; envId: string; requestId: string }
  | { kind: "state"; envId: string; key: string };

export type Topics = ReturnType<typeof createTopics>;

export function createTopics(root: string = DEFAULT_TOPIC_ROOT) {
  const base = `${root}/env`;
  const depth = base.split("/").length;

  return {
    root,
    presence: (envId: string) => `${base}/${envId}/presence`,
    cmd: (envId: string) => `${base}/${envId}/cmd`,
    log: (envId: string, requestId: string) =>
      `${base}/${envId}/log/${requestId}`,
    result: (envId: string, requestId: string) =>
      `${base}/${envId}/result/${requestId}`,
    state: (envId: string, key: string) => `${base}/${envId}/state/${key}`,
    /** 一个集群的全部 topic，给 MQTT 授权用 */
    env: (envId: string) => `${base}/${envId}/#`,
    /** 所有集群的全部 topic，给 cyclops 自己的授权用 */
    all: `${base}/#`,
    allStates: `${base}/+/state/+`,
    allPresence: `${base}/+/presence`,
    allLogs: `${base}/+/log/+`,
    allResults: `${base}/+/result/+`,

    parse(topic: string): ParsedTopic | undefined {
      if (!topic.startsWith(`${base}/`)) {
        return;
      }
      return parseEnvTopic(topic.split("/").slice(depth));
    },
  };
}

/** 解析 `<root>/env/` 之后的部分：`<envId>/<kind>[/<id>]` */
function parseEnvTopic(parts: string[]): ParsedTopic | undefined {
  const [envId, kind, rest] = parts;
  if (!(envId && kind)) {
    return;
  }
  if (parts.length === 2) {
    return kind === "presence" || kind === "cmd" ? { kind, envId } : undefined;
  }
  if (parts.length !== 3 || !rest) {
    return;
  }
  if (kind === "log" || kind === "result") {
    return { kind, envId, requestId: rest };
  }
  if (kind === "state") {
    return { kind, envId, key: rest };
  }
}
