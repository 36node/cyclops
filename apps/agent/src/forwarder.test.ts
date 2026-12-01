import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { createForwardHandler } from "./forwarder";

const servers: Server[] = [];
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

type Seen = { url?: string; headers: Record<string, unknown>; body: string };

async function setup(status = 204) {
  const seen: Seen[] = [];
  const gateway = await listen((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on("end", () => {
      seen.push({ url: request.url, headers: request.headers, body });
      response.writeHead(status);
      response.end("from gateway");
    });
  });
  const forwarder = await listen(
    createForwardHandler({
      gatewayUrl: `${gateway}/gateway/`,
      username: "agent:e1",
      password: "secret",
      host: "127.0.0.1",
      port: 0,
    })
  );
  return { forwarder, seen };
}

describe("forwarder", () => {
  it("带上 agent 凭证转给网关，路径和请求头保留", async () => {
    const { forwarder, seen } = await setup();
    const response = await fetch(`${forwarder}/api/v1/write`, {
      method: "POST",
      headers: {
        "content-type": "application/x-protobuf",
        "content-encoding": "snappy",
        "x-prometheus-remote-write-version": "0.1.0",
        authorization: "Basic forged",
      },
      body: "payload",
    });
    expect(response.status).toBe(204);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("/gateway/api/v1/write");
    expect(seen[0]?.body).toBe("payload");
    expect(seen[0]?.headers.authorization).toBe(
      `Basic ${Buffer.from("agent:e1:secret").toString("base64")}`
    );
    expect(seen[0]?.headers["content-encoding"]).toBe("snappy");
    expect(seen[0]?.headers["x-prometheus-remote-write-version"]).toBe("0.1.0");
  });

  it("网关的状态码原样返回", async () => {
    const { forwarder } = await setup(429);
    const response = await fetch(`${forwarder}/loki/api/v1/push`, {
      method: "POST",
      body: "x",
    });
    expect(response.status).toBe(429);
  });

  it("只转发两个写入接口的 POST", async () => {
    const { forwarder, seen } = await setup();
    expect(
      (await fetch(`${forwarder}/api/v1/query`, { method: "POST" })).status
    ).toBe(404);
    expect((await fetch(`${forwarder}/api/v1/write`)).status).toBe(405);
    expect(seen).toHaveLength(0);
  });

  it("网关连不上返回 502", async () => {
    const forwarder = await listen(
      createForwardHandler({
        gatewayUrl: "http://127.0.0.1:1",
        username: "agent:e1",
        password: "secret",
        host: "127.0.0.1",
        port: 0,
      })
    );
    const response = await fetch(`${forwarder}/api/v1/write`, {
      method: "POST",
      body: "x",
    });
    expect(response.status).toBe(502);
  });
});
