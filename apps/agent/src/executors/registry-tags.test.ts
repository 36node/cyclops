import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { agentRegistryAuth, listRegistryTags } from "./registry-tags";

type Call = { url: string; authorization?: string };

function fakeRegistry(
  handler: (call: Call) => {
    status?: number;
    headers?: Record<string, string>;
    body?: unknown;
  }
) {
  const calls: Call[] = [];
  const fetchImpl = (url: string, init: RequestInit) => {
    const authorization = (init.headers as Record<string, string>)
      .authorization;
    const call = { url, authorization };
    calls.push(call);
    const { status = 200, headers = {}, body = {} } = handler(call);
    return Promise.resolve(
      new Response(JSON.stringify(body), { status, headers })
    );
  };
  return { calls, fetchImpl };
}

const base = { host: "registry.test", repository: "team/charts/app" };
const AUTH = Buffer.from("robot:pw").toString("base64");

describe("listRegistryTags", () => {
  it("Bearer 质询：拿登录信息换令牌，再带令牌查；令牌请求带上仓库给的 scope", async () => {
    const { calls, fetchImpl } = fakeRegistry(({ url, authorization }) => {
      if (url.startsWith("https://auth.test/token")) {
        return authorization === `Basic ${AUTH}`
          ? { body: { token: "t0k" } }
          : { status: 401 };
      }
      return authorization === "Bearer t0k"
        ? { body: { tags: ["1.0.0", "latest"] } }
        : {
            status: 401,
            headers: {
              "www-authenticate":
                'Bearer realm="https://auth.test/token",service="reg",scope="repository:team/charts/app:pull"',
            },
          };
    });
    const tags = await listRegistryTags({ ...base, auth: AUTH, fetchImpl });
    expect(tags).toEqual(["1.0.0", "latest"]);
    expect(calls[0]?.authorization).toBeUndefined();
    expect(calls[1]?.url).toBe(
      "https://auth.test/token?service=reg&scope=repository%3Ateam%2Fcharts%2Fapp%3Apull"
    );
    expect(calls[2]?.url).toBe(
      "https://registry.test/v2/team/charts/app/tags/list?n=200"
    );
  });

  it("Basic 质询：直接带登录信息重试；没有登录信息就报状态码", async () => {
    const handler = ({ authorization }: Call) =>
      authorization === `Basic ${AUTH}`
        ? { body: { tags: ["2.0.0"] } }
        : { status: 401, headers: { "www-authenticate": 'Basic realm="r"' } };
    const withAuth = fakeRegistry(handler);
    expect(
      await listRegistryTags({
        ...base,
        auth: AUTH,
        fetchImpl: withAuth.fetchImpl,
      })
    ).toEqual(["2.0.0"]);
    const anonymous = fakeRegistry(handler);
    await expect(
      listRegistryTags({ ...base, fetchImpl: anonymous.fetchImpl })
    ).rejects.toThrow("401");
  });

  it("分页：跟着 Link 走，但不跟到别的主机", async () => {
    const { calls, fetchImpl } = fakeRegistry(({ url }) => {
      if (url.includes("last=b")) {
        return {
          body: { tags: ["3.0.0"] },
          headers: { link: '<https://evil.test/v2/x/tags/list>; rel="next"' },
        };
      }
      return {
        body: { tags: ["1.0.0", "2.0.0"] },
        headers: {
          link: '</v2/team/charts/app/tags/list?n=200&last=b>; rel="next"',
        },
      };
    });
    expect(await listRegistryTags({ ...base, fetchImpl })).toEqual([
      "1.0.0",
      "2.0.0",
      "3.0.0",
    ]);
    expect(calls).toHaveLength(2);
  });

  it("令牌服务不是加密连接时不把登录信息发过去；plainHttp 时整条链路走 http", async () => {
    const insecure = fakeRegistry(() => ({
      status: 401,
      headers: { "www-authenticate": 'Bearer realm="http://auth.test/token"' },
    }));
    await expect(
      listRegistryTags({ ...base, auth: AUTH, fetchImpl: insecure.fetchImpl })
    ).rejects.toThrow("401");
    expect(insecure.calls).toHaveLength(1);

    const plain = fakeRegistry(() => ({ body: { tags: [] } }));
    await listRegistryTags({
      ...base,
      plainHttp: true,
      fetchImpl: plain.fetchImpl,
    });
    expect(plain.calls[0]?.url.startsWith("http://registry.test/")).toBe(true);
  });

  it("错误信息里没有登录信息和响应内容", async () => {
    const { fetchImpl } = fakeRegistry(() => ({
      status: 403,
      body: { errors: [{ message: "secret-detail" }] },
    }));
    const error = await listRegistryTags({
      ...base,
      auth: AUTH,
      fetchImpl,
    }).catch((caught: Error) => caught);
    expect(String(error)).toContain("403");
    expect(String(error)).not.toContain(AUTH);
    expect(String(error)).not.toContain("secret-detail");
  });
});

describe("agentRegistryAuth", () => {
  it("只取这个仓库的那一条；没有文件、没有这一条都是 undefined", async () => {
    const dir = await mkdtemp(join(tmpdir(), "registry-auth-"));
    const file = join(dir, "config.json");
    await writeFile(
      file,
      JSON.stringify({
        auths: {
          "a.test": { auth: AUTH },
          "b.test": { username: "robot", password: "pw" },
        },
      })
    );
    expect(await agentRegistryAuth("a.test", file)).toBe(AUTH);
    expect(await agentRegistryAuth("b.test", file)).toBe(AUTH);
    expect(await agentRegistryAuth("c.test", file)).toBeUndefined();
    expect(
      await agentRegistryAuth("a.test", join(dir, "none"))
    ).toBeUndefined();
    expect(await agentRegistryAuth("a.test", "")).toBeUndefined();
  });
});
