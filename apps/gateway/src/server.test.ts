import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { compress, uncompress } from "snappyjs";
import { afterEach, describe, expect, it } from "vitest";

import { AuthUnavailableError, createAuthenticator } from "./auth";
import { createHandler, type HandlerOptions } from "./server";
import { bytesField, encodeText } from "./wire";

const servers: Server[] = [];
const logs: string[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
  }
});

async function listen(handler: Parameters<typeof createServer>[1]) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

type Received = { headers: Record<string, unknown>; body: Uint8Array };

/** 假的上游：记录收到的请求，按指定状态码回应 */
async function fakeUpstream(status = 204) {
  const received: Received[] = [];
  const url = await listen((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        headers: request.headers,
        body: new Uint8Array(Buffer.concat(chunks)),
      });
      response.writeHead(status);
      response.end(status >= 400 ? "upstream says no" : "");
    });
  });
  return { url, received };
}

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

const stream = (labels: string) =>
  bytesField(1, bytesField(1, encodeText(labels)));

async function gateway(overrides: Partial<HandlerOptions>) {
  return await listen(
    createHandler({
      authenticate: (header) =>
        Promise.resolve(header === basic("agent:e1", "pw") ? "e1" : null),
      maxBodyBytes: 1000,
      maxDecodedBytes: 5000,
      upstreamTimeoutMs: 2000,
      log: (line) => logs.push(line),
      ...overrides,
    })
  );
}

const push = (url: string, body: Uint8Array, headers: Record<string, string>) =>
  fetch(`${url}/loki/api/v1/push`, {
    method: "POST",
    headers: { "content-type": "application/x-protobuf", ...headers },
    body: Buffer.from(body),
  });

describe("gateway", () => {
  it("改写后转给上游，认证和租户头用网关自己的", async () => {
    const upstream = await fakeUpstream();
    const url = await gateway({
      loki: {
        url: upstream.url,
        headers: { "x-scope-orgid": "central", authorization: "Basic dXA=" },
      },
    });
    const response = await push(url, compress(stream('{cluster="other"}')), {
      authorization: basic("agent:e1", "pw"),
      "x-scope-orgid": "forged",
    });

    expect(response.status).toBe(204);
    const [request] = upstream.received;
    expect(request?.headers["x-scope-orgid"]).toBe("central");
    expect(request?.headers.authorization).toBe("Basic dXA=");
    expect(
      new TextDecoder().decode(uncompress(request?.body ?? new Uint8Array()))
    ).toContain('{cluster="e1"}');
  });

  it("凭证不对是 401，不转发", async () => {
    const upstream = await fakeUpstream();
    const url = await gateway({ loki: { url: upstream.url, headers: {} } });
    const response = await push(url, compress(stream("{}")), {
      authorization: basic("agent:e1", "wrong"),
    });
    expect(response.status).toBe(401);
    expect(upstream.received).toHaveLength(0);
  });

  it("凭证校验后端不可用是 503（采集端会重试）", async () => {
    const url = await gateway({
      loki: { url: "http://127.0.0.1:1", headers: {} },
      authenticate: () => Promise.reject(new AuthUnavailableError("down")),
    });
    const response = await push(url, compress(stream("{}")), {});
    expect(response.status).toBe(503);
  });

  it("上游连不上是 502，上游的错误码原样返回", async () => {
    const authorization = basic("agent:e1", "pw");
    const down = await gateway({
      loki: { url: "http://127.0.0.1:1", headers: {} },
    });
    expect(
      (await push(down, compress(stream("{}")), { authorization })).status
    ).toBe(502);

    const upstream = await fakeUpstream(429);
    const limited = await gateway({ loki: { url: upstream.url, headers: {} } });
    expect(
      (await push(limited, compress(stream("{}")), { authorization })).status
    ).toBe(429);
  });

  it("上游的 401 / 403 / 404 是网关配置问题，返回 502 而不是让采集端丢数据", async () => {
    const authorization = basic("agent:e1", "pw");
    for (const status of [401, 403, 404]) {
      const upstream = await fakeUpstream(status);
      const url = await gateway({ loki: { url: upstream.url, headers: {} } });
      const response = await push(url, compress(stream("{}")), {
        authorization,
      });
      expect(response.status).toBe(502);
    }
  });

  it("没配置上游是 503", async () => {
    const url = await gateway({});
    const response = await push(url, compress(stream("{}")), {
      authorization: basic("agent:e1", "pw"),
    });
    expect(response.status).toBe(503);
  });

  it("拒绝不能改写的格式、过大的请求和损坏的请求体", async () => {
    const upstream = await fakeUpstream();
    const url = await gateway({ loki: { url: upstream.url, headers: {} } });
    const authorization = basic("agent:e1", "pw");

    const json = await push(url, encodeText("{}"), {
      authorization,
      "content-type": "application/json",
    });
    expect(json.status).toBe(415);

    const big = await push(url, new Uint8Array(2000), { authorization });
    expect(big.status).toBe(413);

    // 声明解压后有 1GB 的 snappy 头
    const bomb = await push(
      url,
      Uint8Array.from([0x80, 0x80, 0x80, 0x80, 0x04, 0]),
      {
        authorization,
      }
    );
    expect(bomb.status).toBe(413);

    const broken = await push(url, compress(Uint8Array.from([0x0a, 0x7f, 1])), {
      authorization,
    });
    expect(broken.status).toBe(400);
    expect(upstream.received).toHaveLength(0);
  });

  it("remote write v2 不接受", async () => {
    const upstream = await fakeUpstream();
    const url = await gateway({
      prometheus: { url: upstream.url, headers: {} },
    });
    const response = await fetch(`${url}/api/v1/write`, {
      method: "POST",
      headers: {
        authorization: basic("agent:e1", "pw"),
        "content-type":
          "application/x-protobuf;proto=io.prometheus.write.v2.Request",
      },
      body: Buffer.from(compress(new Uint8Array())),
    });
    expect(response.status).toBe(415);
  });
});

describe("createAuthenticator", () => {
  const hook = (result: object, status = 200) => {
    const calls: unknown[] = [];
    const fake = ((_url: unknown, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return Promise.resolve(new Response(JSON.stringify(result), { status }));
    }) as typeof fetch;
    return { fake, calls };
  };
  const options = {
    url: "http://web/api/agent/verify",
    token: "t",
    timeoutMs: 1000,
  };

  it("通过时返回用户名里的集群 id，并缓存", async () => {
    const { fake, calls } = hook({ result: "allow", is_superuser: false });
    const authenticate = createAuthenticator({ ...options, fetch: fake });
    expect(await authenticate(basic("agent:k8s-uat", "pw"))).toBe("k8s-uat");
    expect(await authenticate(basic("agent:k8s-uat", "pw"))).toBe("k8s-uat");
    expect(calls).toEqual([{ username: "agent:k8s-uat", password: "pw" }]);
  });

  it("拒绝 cyclops 的服务账号和不是 agent 的用户名", async () => {
    const superuser = hook({ result: "allow", is_superuser: true });
    const authenticate = createAuthenticator({
      ...options,
      fetch: superuser.fake,
    });
    expect(await authenticate(basic("agent:e1", "pw"))).toBeNull();
    expect(await authenticate(basic("cyclops", "pw"))).toBeNull();
    expect(await authenticate(basic("agent:Bad_Env", "pw"))).toBeNull();
    expect(await authenticate(undefined)).toBeNull();
    expect(superuser.calls).toHaveLength(1);
  });

  it("deny 返回 null，接口出错抛 AuthUnavailableError", async () => {
    const denied = createAuthenticator({
      ...options,
      fetch: hook({ result: "deny" }).fake,
    });
    expect(await denied(basic("agent:e1", "pw"))).toBeNull();

    const failing = createAuthenticator({
      ...options,
      fetch: hook({}, 500).fake,
    });
    await expect(failing(basic("agent:e1", "pw"))).rejects.toBeInstanceOf(
      AuthUnavailableError
    );
  });
});
