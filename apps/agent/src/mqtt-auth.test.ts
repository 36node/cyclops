import { describe, expect, it, vi } from "vitest";

import {
  MqttCredentialRejectedError,
  mqttTokenUrl,
  resolveMqttAuth,
} from "./mqtt-auth";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const base = {
  brokerUrl: "wss://cyclops.example.com/mqtt",
  username: "agent:e1",
  password: "cya_secret",
  retryMs: 1,
  log: vi.fn(),
};

describe("mqttTokenUrl", () => {
  it("从 broker 地址推出：wss → https，ws → http，保留端口", () => {
    expect(mqttTokenUrl({ brokerUrl: "wss://c.example.com/mqtt" })).toBe(
      "https://c.example.com/api/agent/mqtt-token"
    );
    expect(mqttTokenUrl({ brokerUrl: "ws://c.example.com:8080/mqtt" })).toBe(
      "http://c.example.com:8080/api/agent/mqtt-token"
    );
  });

  it("CYCLOPS_URL 优先；TCP 地址推不出来", () => {
    expect(
      mqttTokenUrl({
        brokerUrl: "ws://host.docker.internal:8083/mqtt",
        cyclopsUrl: "http://host.docker.internal:3001",
      })
    ).toBe("http://host.docker.internal:3001/api/agent/mqtt-token");
    expect(mqttTokenUrl({ brokerUrl: "mqtt://emqx:1883" })).toBeUndefined();
  });
});

describe("resolveMqttAuth", () => {
  it("换到 token：用控制端给的前缀，第一次连接用启动时换的，之后每次换新的", async () => {
    let n = 0;
    const fetch = vi.fn(() => {
      n += 1;
      return Promise.resolve(
        json(200, {
          token: `t${n}`,
          expiresIn: 90_000,
          topicRoot: "cyclops-wt",
        })
      );
    });
    const auth = await resolveMqttAuth({ ...base, fetch });
    expect(auth).toMatchObject({ jwt: true, topicRoot: "cyclops-wt" });
    expect(fetch).toHaveBeenCalledWith(
      "https://cyclops.example.com/api/agent/mqtt-token",
      expect.objectContaining({
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from("agent:e1:cya_secret").toString("base64")}`,
        },
      })
    );
    expect(await auth.getPassword()).toEqual({
      password: "t1",
      expiresIn: 90_000,
    });
    expect(await auth.getPassword()).toEqual({
      password: "t2",
      expiresIn: 90_000,
    });
  });

  it("控制端是旧版本（404）：直接用凭证，默认前缀", async () => {
    const auth = await resolveMqttAuth({
      ...base,
      fetch: vi.fn(() => Promise.resolve(json(404, {}))),
    });
    expect(auth).toMatchObject({ jwt: false, topicRoot: "cyclops" });
    expect(await auth.getPassword()).toEqual({ password: "cya_secret" });
  });

  it("推不出地址时直接用凭证", async () => {
    const fetch = vi.fn();
    const auth = await resolveMqttAuth({
      ...base,
      brokerUrl: "mqtt://emqx:1883",
      fetch,
    });
    expect(auth.jwt).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("凭证被拒绝时报错，不重试", async () => {
    const fetch = vi.fn(() => Promise.resolve(json(401, {})));
    await expect(resolveMqttAuth({ ...base, fetch })).rejects.toBeInstanceOf(
      MqttCredentialRejectedError
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("控制端暂时不可用时重试", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(json(502, {}))
      .mockResolvedValueOnce(
        json(200, { token: "t", expiresIn: 60, topicRoot: "cyclops" })
      );
    const auth = await resolveMqttAuth({ ...base, fetch });
    expect(auth.jwt).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
