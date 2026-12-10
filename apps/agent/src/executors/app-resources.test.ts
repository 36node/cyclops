import type { Target } from "@repo/agent-protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RunOptions } from "../exec";

const state = vi.hoisted(() => ({
  inventory: "",
  installed: true,
  claims: [] as {
    metadata: {
      name: string;
      uid: string;
      labels: Record<string, string>;
      annotations: Record<string, string>;
    };
  }[],
  removed: [] as { name: string; uid: string }[],
  failDelete: "",
}));
const annotations = {
  "meta.helm.sh/release-name": "pr-2",
  "meta.helm.sh/release-namespace": "preview",
};
vi.mock("../exec", () => ({
  runOrThrow: (command: string, args: string[], options?: RunOptions) => {
    let stdout = "";
    if (command === "helm" && args.includes("list")) {
      stdout = state.installed ? '[{"name":"pr-2"}]' : "[]";
    }
    if (command === "helm" && args.includes("manifest")) {
      stdout = JSON.stringify({
        kind: "StatefulSet",
        metadata: { name: "pr-2-db" },
        spec: { volumeClaimTemplates: [{ metadata: { name: "data" } }] },
      });
    }
    if (args.includes("get") && args.includes("statefulset")) {
      stdout = JSON.stringify({
        kind: "StatefulSet",
        metadata: { name: "pr-2-db", annotations },
      });
    }
    if (args.includes("get") && args.includes("configmap")) {
      stdout = state.inventory;
    }
    if (args.includes("get") && args.includes("pvc")) {
      const name = args[args.indexOf("pvc") + 1];
      stdout =
        name === "-o"
          ? JSON.stringify({ items: state.claims })
          : JSON.stringify(
              state.claims.find((entry) => entry.metadata.name === name) ?? null
            );
      if (stdout === "null") {
        stdout = "";
      }
    }
    if (
      args.includes("-f") &&
      (args.includes("create") || args.includes("replace"))
    ) {
      state.inventory = options?.input ?? "";
    }
    if (args.includes("patch")) {
      const name = args[args.indexOf("pvc") + 1];
      const claim = state.claims.find((entry) => entry.metadata.name === name);
      const patch = JSON.parse(args[args.indexOf("-p") + 1] ?? "[]") as {
        value: Record<string, string>;
      }[];
      if (claim) {
        claim.metadata.labels = patch[1]?.value ?? {};
      }
    }
    if (args.includes("--raw")) {
      const name = args[args.indexOf("--raw") + 1]?.split("/").at(-1) ?? "";
      if (name === state.failDelete) {
        return Promise.reject(new Error("storage unavailable"));
      }
      const body = JSON.parse(options?.input ?? "{}") as {
        preconditions: { uid: string };
      };
      state.removed.push({ name, uid: body.preconditions.uid });
      state.claims = state.claims.filter(
        (entry) => entry.metadata.name !== name
      );
    }
    return Promise.resolve({ stdout, stderr: "", code: 0, stopped: false });
  },
}));

import { createAppResourceStore, isStatefulClaim } from "./app-resources";

const target: Target = { type: "helm", namespace: "preview", release: "pr-2" };
const createStore = () =>
  createAppResourceStore({
    kubectlContext: [],
    helmContext: [],
    agentId: "agent",
  });
const claim = (name: string, uid = name) => ({
  metadata: { name, uid, labels: {}, annotations: {} },
});
const log = vi.fn();
beforeEach(() => {
  state.inventory = "";
  state.installed = true;
  state.claims = [];
  state.removed = [];
  state.failDelete = "";
});

describe("durable app resource inventory", () => {
  it("精确区分 StatefulSet 和序号，不匹配相近 release 或任意后缀", () => {
    expect(isStatefulClaim("data-pr-2-db-0", "pr-2-db", "data")).toBe(true);
    expect(isStatefulClaim("data-pr-22-db-0", "pr-2-db", "data")).toBe(false);
    expect(isStatefulClaim("data-pr-2-db-backup", "pr-2-db", "data")).toBe(
      false
    );
  });
  it("记录卷 UID，卸载和 agent 重启后仍能精确清理", async () => {
    state.claims = [
      claim("data-pr-2-db-0"),
      claim("data-pr-22-db-0"),
      claim("shared-data"),
    ];
    await createStore().capture(target, "app-abc123");
    state.installed = false;
    const restarted = createStore();
    await restarted.capture(target, "app-abc123", "cleanup");
    await restarted.cleanup(target, "app-abc123", log);
    expect(state.removed).toEqual([
      { name: "data-pr-2-db-0", uid: "data-pr-2-db-0" },
    ]);
    expect(state.claims).toHaveLength(2);
    await expect(
      restarted.capture(target, "app-abc123", "deploy")
    ).rejects.toThrow("已开始删除");
  });
  it("卸载后不按旧 StatefulSet 模板接管新出现的卷", async () => {
    state.claims = [claim("data-pr-2-db-0")];
    await createStore().capture(target, "app-abc123");
    state.installed = false;
    state.claims.push(claim("data-pr-2-db-1"));
    await createStore().capture(target, "app-abc123", "cleanup");
    await createStore().cleanup(target, "app-abc123", log);
    expect(state.claims.map((entry) => entry.metadata.name)).toEqual([
      "data-pr-2-db-1",
    ]);
  });
  it("同名 PVC 被重建时不删除新 UID", async () => {
    state.claims = [claim("data-pr-2-db-0")];
    await createStore().capture(target, "app-abc123");
    const first = state.claims[0];
    if (first) {
      first.metadata.uid = "replacement";
    }
    await expect(
      createStore().cleanup(target, "app-abc123", log)
    ).rejects.toThrow("UID");
    expect(state.removed).toEqual([]);
  });
  it("部分清理失败保留清单，重试只清理剩余卷", async () => {
    state.claims = [claim("data-pr-2-db-0"), claim("data-pr-2-db-1")];
    await createStore().capture(target, "app-abc123", "cleanup");
    state.failDelete = "data-pr-2-db-1";
    await expect(
      createStore().cleanup(target, "app-abc123", log)
    ).rejects.toThrow("storage unavailable");
    state.failDelete = "";
    await createStore().cleanup(target, "app-abc123", log);
    expect(state.removed.map((entry) => entry.name)).toEqual([
      "data-pr-2-db-0",
      "data-pr-2-db-1",
    ]);
  });
  it("旧 release 已卸载且没有证据时拒绝；从未部署的草稿可清理", async () => {
    state.installed = false;
    await expect(
      createStore().capture(target, "app-abc123", "cleanup")
    ).rejects.toThrow("没有卷归属清单");
    await createStore().capture(target, "app-abc123", "draft-cleanup");
    await createStore().cleanup(target, "app-abc123", log);
    expect(state.removed).toEqual([]);
  });
});
