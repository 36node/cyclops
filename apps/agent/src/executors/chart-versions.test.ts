import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** 命名空间里的仓库凭证 Secret（kubectl get 的输出）；null 表示没有 */
let namespaceSecret: string | null = null;

vi.mock("../exec", () => {
  const run = (_command: string, args: string[]) =>
    Promise.resolve(
      args.includes("get") && args.includes("secret") && namespaceSecret
        ? { code: 0, stdout: namespaceSecret, stderr: "", stopped: false }
        : { code: 1, stdout: "", stderr: "NotFound", stopped: false }
    );
  return { run, runOrThrow: run };
});

import { createHelmExecutor, DEFAULT_AGENT_ID } from "./helm";

const encode = (text: string) => Buffer.from(text).toString("base64");
const NAMESPACE_AUTH = encode("ns-user:ns-pw");
const AGENT_AUTH = encode("agent-user:agent-pw");
const chart = { ref: "oci://registry.test/team/charts/app" };

function secretFor(host: string, auth: string): string {
  return JSON.stringify({
    metadata: {
      name: "cyclops-registry-credentials",
      labels: {
        "cyclops.36node.com/managed": "true",
        "cyclops.36node.com/secret-kind": "registry",
      },
    },
    data: {
      ".dockerconfigjson": encode(
        JSON.stringify({ auths: { [host]: { auth } } })
      ),
    },
  });
}

describe("chartVersions 用哪条凭证", () => {
  let used: (string | undefined)[] = [];
  let registryConfigFile = "";

  beforeEach(async () => {
    used = [];
    namespaceSecret = null;
    const dir = await mkdtemp(join(tmpdir(), "chart-versions-"));
    registryConfigFile = join(dir, "config.json");
    await writeFile(
      registryConfigFile,
      JSON.stringify({ auths: { "registry.test": { auth: AGENT_AUTH } } })
    );
    // 仓库要求 Basic 登录：记下每次带的是什么
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      const header = (init.headers as Record<string, string>).authorization;
      used.push(header);
      return Promise.resolve(
        header
          ? Response.json({ tags: ["1.0.0", "1.1.0", "latest"] })
          : new Response("{}", {
              status: 401,
              headers: { "www-authenticate": 'Basic realm="r"' },
            })
      );
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const executor = (file?: string) =>
    createHelmExecutor({
      agentId: DEFAULT_AGENT_ID,
      plainHttp: false,
      registryConfigFile: file,
      secretChecksumKey: "k",
    });

  it("命名空间里有这个仓库的凭证：用它，不用 agent 的", async () => {
    namespaceSecret = secretFor("registry.test", NAMESPACE_AUTH);
    const versions = await executor(registryConfigFile).chartVersions(
      chart,
      "u-me"
    );
    expect(versions).toEqual(["1.1.0", "1.0.0"]);
    expect(used.at(-1)).toBe(`Basic ${NAMESPACE_AUTH}`);
  });

  it("命名空间里只有别的仓库的凭证：不回退到 agent 默认凭证", async () => {
    namespaceSecret = secretFor("other.test", NAMESPACE_AUTH);
    await expect(
      executor(registryConfigFile).chartVersions(chart, "u-me")
    ).rejects.toThrow("401");
    expect(used).not.toContain(`Basic ${AGENT_AUTH}`);
  });

  it("都没有：匿名，仓库拒绝时报状态码", async () => {
    await expect(executor().chartVersions(chart, "u-me")).rejects.toThrow(
      "401"
    );
    expect(used).toEqual([undefined]);
  });
});
