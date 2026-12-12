import { describe, expect, it } from "vitest";

import {
  checkRendered,
  DEFAULT_AGENT_ID,
  ownedSelectors,
  releaseLabels,
} from "./helm";

const target = { release: "demo-q3d8tw", namespace: "u-admin" };
const policy = { namespacedOnly: true, namePrefix: true };
const kinds = new Set(["Deployment", "Service", "ConfigMap", "Job"]);

describe("checkRendered", () => {
  it("接受带前缀的命名空间级资源", () => {
    expect(
      checkRendered(
        [
          { kind: "Deployment", metadata: { name: "demo-q3d8tw-web" } },
          { kind: "Service", metadata: { name: "demo-q3d8tw" } },
          {
            kind: "ConfigMap",
            metadata: { name: "demo-q3d8tw-config", namespace: "u-admin" },
          },
        ],
        target,
        policy,
        kinds
      )
    ).toEqual([]);
  });

  it("拒绝集群级资源", () => {
    const violations = checkRendered(
      [{ kind: "ClusterRole", metadata: { name: "demo-q3d8tw-admin" } }],
      target,
      policy,
      kinds
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("集群级资源");
  });

  it("拒绝写到别的命名空间", () => {
    const violations = checkRendered(
      [
        {
          kind: "ConfigMap",
          metadata: { name: "demo-q3d8tw-config", namespace: "kube-system" },
        },
      ],
      target,
      policy,
      kinds
    );
    expect(violations[0]).toContain("kube-system");
  });

  it("拒绝名字不带 release 前缀的资源，名字只是相似也不行", () => {
    const violations = checkRendered(
      [
        { kind: "Deployment", metadata: { name: "web" } },
        { kind: "Job", metadata: { name: "demo-q3d8twx-migrate" } },
      ],
      target,
      policy,
      kinds
    );
    expect(violations).toHaveLength(2);
  });

  it("关掉前缀检查时只查资源范围", () => {
    expect(
      checkRendered(
        [
          { kind: "Deployment", metadata: { name: "web" } },
          { kind: "StatefulSet", metadata: { name: "worker" } },
        ],
        target,
        { namespacedOnly: true, namePrefix: false },
        new Set([...kinds, "StatefulSet"])
      )
    ).toEqual([]);
    expect(
      checkRendered(
        [
          { kind: "ClusterRole", metadata: { name: "admin" } },
          {
            kind: "Deployment",
            metadata: { name: "web", namespace: "another-app" },
          },
        ],
        target,
        { namespacedOnly: true, namePrefix: false },
        kinds
      )
    ).toHaveLength(2);
  });
});

describe("agent 的归属标签", () => {
  it("部署时打上管理标签和 agent 标签", () => {
    expect(releaseLabels("cyclops-agent-wt1")).toBe(
      "cyclops.36node.com/managed=true,cyclops.36node.com/agent=cyclops-agent-wt1"
    );
  });

  it("普通 agent 只认带自己标签的 release", () => {
    expect(ownedSelectors("cyclops-agent-wt1")).toEqual([
      "cyclops.36node.com/managed=true,cyclops.36node.com/agent=cyclops-agent-wt1",
    ]);
  });

  it("默认 namespace 里的 agent 还认没有 agent 标签的旧 release", () => {
    expect(ownedSelectors(DEFAULT_AGENT_ID)).toEqual([
      "cyclops.36node.com/managed=true,cyclops.36node.com/agent=cyclops-agent",
      "cyclops.36node.com/managed=true,!cyclops.36node.com/agent",
    ]);
  });
});
