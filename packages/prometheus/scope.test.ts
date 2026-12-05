import { describe, expect, it } from "vitest";

import { ClusterScopeError, clusterMatcher, scopeQuery } from "./scope";

const remote = { id: "k8s-prod", local: false };
const local = { id: "k8s-mgmt", local: true };

describe("clusterMatcher", () => {
  it("matches exactly one cluster", () => {
    expect(clusterMatcher(remote)).toBe('cluster="k8s-prod"');
  });

  it("also matches unlabeled series for the management cluster", () => {
    expect(clusterMatcher(local)).toBe('cluster=~"k8s-mgmt|"');
    expect(clusterMatcher({ id: "a.b", local: true })).toBe(
      'cluster=~"a\\\\.b|"'
    );
  });

  it("refuses ids that could break out of the matcher", () => {
    for (const id of ['x"} or up{a="', "", "a|b", "a b", ".*"]) {
      expect(() => clusterMatcher({ id, local: false })).toThrow(
        ClusterScopeError
      );
    }
  });
});

describe("scopeQuery", () => {
  it("leaves the query alone without a scope", () => {
    expect(scopeQuery("sum(up)")).toBe("sum(up)");
  });

  it.each([
    ["up", 'up{cluster="k8s-prod"}'],
    ["foo{}", 'foo{cluster="k8s-prod"}'],
    ['foo{a="b"}', 'foo{cluster="k8s-prod",a="b"}'],
    ['{__name__="up"}', '{cluster="k8s-prod",__name__="up"}'],
    [
      'sum(rate(node_cpu_seconds_total{mode="idle"}[5m]))',
      'sum(rate(node_cpu_seconds_total{cluster="k8s-prod",mode="idle"}[5m]))',
    ],
    ["foo offset 5m", 'foo{cluster="k8s-prod"} offset 5m'],
    ["rate(foo[5m])", 'rate(foo{cluster="k8s-prod"}[5m])'],
    ["1 - a / b", '1 - a{cluster="k8s-prod"} / b{cluster="k8s-prod"}'],
    [
      'a{x="1"} * on (namespace, pod) group_left() (b{phase="Running"} == 1)',
      'a{cluster="k8s-prod",x="1"} * on (namespace, pod) group_left() (b{cluster="k8s-prod",phase="Running"} == 1)',
    ],
    [
      "sum by (instance) (count by (instance, cpu) (foo))",
      'sum by (instance) (count by (instance, cpu) (foo{cluster="k8s-prod"}))',
    ],
  ])("scopes every selector in %s", (query, expected) => {
    expect(scopeQuery(query, remote)).toBe(expected);
  });

  it("uses the management cluster matcher", () => {
    expect(scopeQuery('foo{a="b"}', local)).toBe(
      'foo{cluster=~"k8s-mgmt|",a="b"}'
    );
  });

  it("fails closed on queries it cannot parse or that have no selector", () => {
    expect(() => scopeQuery("sum(", remote)).toThrow(ClusterScopeError);
    expect(() => scopeQuery("foo{", remote)).toThrow(ClusterScopeError);
    expect(() => scopeQuery("1 + 1", remote)).toThrow(ClusterScopeError);
  });
});
