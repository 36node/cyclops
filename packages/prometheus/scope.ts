import { parser } from "@prometheus-io/lezer-promql";

/**
 * 查询限定在哪个集群。`cluster` 标签由观测网关按 agent 凭证写入（见 docs/architecture/deploy/observability.md）。
 *
 * 管理集群自己的数据由集群里的 Prometheus 直接采集，不经过网关，没有 `cluster` 标签；
 * Prometheus 的 `external_labels` 只在数据发往外部时附加，本地查询里看不到。
 * 所以 `local` 为 true 时同时匹配「标签等于这个 id」和「没有这个标签」。
 */
export type ClusterScope = { id: string; local: boolean };

const CLUSTER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;
const REGEX_META = /[.]/g;

export class ClusterScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClusterScopeError";
  }
}

/** 集群条件，如 `cluster="k8s-prod"`；管理集群是 `cluster=~"k8s-mgmt|"` */
export function clusterMatcher(scope: ClusterScope): string {
  // id 会拼进 PromQL。调用方应当只传登记过的集群 id，这里再挡一次
  if (!CLUSTER_ID_PATTERN.test(scope.id)) {
    throw new ClusterScopeError(`集群 id 不合法: ${scope.id}`);
  }
  return scope.local
    ? `cluster=~"${scope.id.replace(REGEX_META, "\\\\.")}|"`
    : `cluster="${scope.id}"`;
}

/**
 * 给 PromQL 里的每个向量选择器加上集群条件。
 *
 * 用解析器定位选择器，而不是让每条查询自己拼：新写的查询不会漏掉条件。
 * 解析不了的查询直接报错，不会不带条件地发出去。
 */
export function scopeQuery(query: string, scope?: ClusterScope): string {
  if (!scope) {
    return query;
  }
  const matcher = clusterMatcher(scope);
  const edits: { at: number; text: string }[] = [];
  let broken = false;

  parser.parse(query).iterate({
    enter: (node) => {
      if (node.type.isError) {
        broken = true;
        return;
      }
      if (node.name !== "VectorSelector") {
        return;
      }
      const matchers = node.node.getChild("LabelMatchers");
      if (!matchers) {
        // foo → foo{cluster="x"}
        edits.push({ at: node.to, text: `{${matcher}}` });
        return;
      }
      // foo{} → foo{cluster="x"}；foo{a="b"} → foo{cluster="x",a="b"}
      const empty = matchers.node.firstChild === null;
      edits.push({
        at: matchers.from + 1,
        text: empty ? matcher : `${matcher},`,
      });
    },
  });

  if (broken) {
    throw new ClusterScopeError(`PromQL 解析失败，不能加集群条件: ${query}`);
  }
  if (edits.length === 0) {
    throw new ClusterScopeError(
      `PromQL 里没有可以加集群条件的选择器: ${query}`
    );
  }

  let scoped = query;
  for (const edit of edits.sort((left, right) => right.at - left.at)) {
    scoped = `${scoped.slice(0, edit.at)}${edit.text}${scoped.slice(edit.at)}`;
  }
  return scoped;
}
