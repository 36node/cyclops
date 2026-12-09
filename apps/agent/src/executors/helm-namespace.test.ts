import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RunResult } from "../exec";

const calls: { command: string; args: string[] }[] = [];
let respond: (command: string, args: string[]) => Partial<RunResult> =
  () => ({});

vi.mock("../exec", () => {
  const run = (command: string, args: string[]) => {
    calls.push({ command, args });
    return Promise.resolve({
      code: 0,
      stdout: "",
      stderr: "",
      stopped: false,
      ...respond(command, args),
    });
  };
  return {
    run,
    runOrThrow: async (command: string, args: string[]) => {
      const result = await run(command, args);
      if (result.code !== 0) {
        throw new Error(result.stderr);
      }
      return result;
    },
  };
});

const { createHelmExecutor } = await import("./helm");

const executor = createHelmExecutor({
  agentId: "cyclops-agent",
  plainHttp: false,
  secretChecksumKey: "k",
});
const log = () => {
  // 测试里不看日志
};

const namespaceJson = (labels: Record<string, string>) => ({
  stdout: JSON.stringify({ metadata: { labels } }),
});
const deleted = () =>
  calls.some(
    (call) => call.args.includes("delete") && call.args.includes("namespace")
  );

beforeEach(() => {
  calls.length = 0;
  respond = () => ({});
});

describe("删除命名空间（ADR-0011）", () => {
  it("cyclops 建的、里面没有 release：删掉，不等它删完", async () => {
    respond = (command) =>
      command === "kubectl"
        ? namespaceJson({ "cyclops.36node.com/managed": "true" })
        : { stdout: "" };
    await executor.deleteNamespace("my-app-pr-22", log);
    const del = calls.find((call) => call.args.includes("delete"));
    expect(del?.args).toEqual([
      "delete",
      "namespace",
      "my-app-pr-22",
      "--wait=false",
    ]);
  });

  it("不存在算成功", async () => {
    respond = () => ({ code: 1, stderr: 'namespaces "x" NotFound' });
    await executor.deleteNamespace("my-app-pr-22", log);
    expect(deleted()).toBe(false);
  });

  it("没有管理标签的不删", async () => {
    respond = () => namespaceJson({});
    await expect(executor.deleteNamespace("my-app-pr-22", log)).rejects.toThrow(
      "不是 cyclops 建的"
    );
    expect(deleted()).toBe(false);
  });

  it("还有 release 的不删", async () => {
    respond = (command) =>
      command === "kubectl"
        ? namespaceJson({ "cyclops.36node.com/managed": "true" })
        : { stdout: "legacy-app\n" };
    await expect(executor.deleteNamespace("my-app-pr-22", log)).rejects.toThrow(
      "legacy-app"
    );
    expect(deleted()).toBe(false);
  });
});
