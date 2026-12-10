/**
 * 一个集群里可以装多个 agent（如生产控制端和 UAT 各一个，本机每个 worktree 一个），
 * 每个 agent 的身份是它所在的 namespace。它部署的 release、写的命名空间级 Secret 都打上
 * 这个标签，别的 agent 不认、不改。
 */
export const AGENT_LABEL = "cyclops.36node.com/agent";

/** 加这个标签之前写的东西没有它，算作默认 namespace 里那个 agent 的 */
export const DEFAULT_AGENT_ID = "cyclops-agent";

/** 带这些标签的对象是不是这个 agent 的：标签对上，或者没有标签而自己是默认 agent */
export function ownedByAgent(
  labels: Record<string, string> | undefined,
  agentId: string
): boolean {
  const owner = labels?.[AGENT_LABEL];
  return owner === undefined ? agentId === DEFAULT_AGENT_ID : owner === agentId;
}
