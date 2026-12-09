import { matchesPrefix, parsePattern } from "@repo/agent-protocol";

/**
 * 命名空间模式的纯规则（ADR-0011），不碰数据库，方便单独测试。
 */

/** 每个模式同时最多这么多个派生的命名空间：令牌泄露或 CI 写错时不会无限建下去 */
export const MAX_DERIVED_NAMESPACES = 30;

/** 两个前缀互为前缀时，同一个命名空间会落进两个模式，不允许同时存在 */
export const prefixesOverlap = (a: string, b: string) =>
  a.startsWith(b) || b.startsWith(a);

/** 命名空间落在哪个模式里（模式之间不重叠，最多一个） */
export function findPrefix(
  prefixes: readonly string[],
  namespace: string
): string | null {
  return prefixes.find((prefix) => matchesPrefix(prefix, namespace)) ?? null;
}

/**
 * 令牌范围是否放行「集群/命名空间」。范围为空表示账号能用的全部；
 * 一项可以是 `集群/命名空间`，也可以是 `集群/前缀*`
 */
export function tokenAllows(
  scopes: readonly string[],
  cluster: string,
  namespace: string
): boolean {
  if (scopes.length === 0) {
    return true;
  }
  return scopes.some((scope) => {
    const [scopeCluster, scopeNamespace] = scope.split("/");
    if (scopeCluster !== cluster || !scopeNamespace) {
      return false;
    }
    const prefix = parsePattern(scopeNamespace);
    return prefix
      ? matchesPrefix(prefix, namespace)
      : scopeNamespace === namespace;
  });
}
