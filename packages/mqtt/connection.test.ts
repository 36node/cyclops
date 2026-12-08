import { EventEmitter } from "node:events";

import type { IClientOptions, MqttClient } from "mqtt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MqttConnection, type MqttCredential } from "./connection";

/** 只实现 MqttConnection 用到的那部分 mqtt.js 客户端 */
class FakeClient extends EventEmitter {
  connected = false;
  disconnecting = false;
  disconnected = false;
  connects: string[] = [];
  ends = 0;
  subscribed: string[] = [];

  readonly options: IClientOptions;

  constructor(options: IClientOptions) {
    super();
    this.options = options;
  }

  connect() {
    this.connects.push(String(this.options.password));
    return this;
  }

  reconnect() {
    this.disconnecting = false;
    this.disconnected = false;
    return this.connect();
  }

  /** broker 接受了连接 */
  accept(sessionPresent = false) {
    this.connected = true;
    this.emit("connect", { sessionPresent });
  }

  /** broker 拒绝了连接 */
  reject(code: number) {
    this.emit("error", Object.assign(new Error("rejected"), { code }));
    this.emit("close");
  }

  drop() {
    this.connected = false;
    this.emit("close");
  }

  end() {
    this.ends += 1;
    this.connected = false;
    this.disconnected = true;
    this.emit("close");
    return this;
  }

  endAsync() {
    this.connected = false;
    this.disconnected = true;
    return Promise.resolve();
  }

  subscribeAsync(filter: string) {
    this.subscribed.push(filter);
    return Promise.resolve([]);
  }
}

function setup(getPassword?: () => Promise<MqttCredential>) {
  let client: FakeClient | undefined;
  const connection = new MqttConnection({
    url: "ws://broker/mqtt",
    clientId: "test",
    password: getPassword ? undefined : "static",
    getPassword,
    refreshRetryMs: 60_000,
    connect: (_url, options) => {
      client = new FakeClient(options);
      return client as unknown as MqttClient;
    },
  });
  if (!client) {
    throw new Error("client not created");
  }
  return { connection, client };
}

const HOUR = 3600;

describe("MqttConnection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("静态密码直接连，用持久会话和遗嘱延迟", async () => {
    const { client } = setup();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.connects).toEqual(["static"]);
    expect(client.options.clean).toBe(false);
    expect(client.options.properties?.sessionExpiryInterval).toBe(120);
  });

  it("首次连接前取 token", async () => {
    const getPassword = vi.fn(async () => ({
      password: "t1",
      expiresIn: 25 * HOUR,
    }));
    const { client } = setup(getPassword);
    await vi.advanceTimersByTimeAsync(0);
    expect(getPassword).toHaveBeenCalledTimes(1);
    expect(client.connects).toEqual(["t1"]);
  });

  it("剩 1 小时时换 token，正常断开后立刻用新 token 重连", async () => {
    let n = 0;
    const getPassword = vi.fn(() => {
      n += 1;
      return Promise.resolve({ password: `t${n}`, expiresIn: 25 * HOUR });
    });
    const { client } = setup(getPassword);
    await vi.advanceTimersByTimeAsync(0);
    client.accept();

    await vi.advanceTimersByTimeAsync(24 * HOUR * 1000 - 1000);
    expect(client.ends).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.ends).toBe(1);
    // 不等 3 秒的重连间隔
    await vi.advanceTimersByTimeAsync(10);
    expect(client.connects).toEqual(["t1", "t2"]);
  });

  it("换 token 失败时保持现有连接，过一会儿再试", async () => {
    const getPassword = vi
      .fn<() => Promise<MqttCredential>>()
      .mockResolvedValueOnce({ password: "t1", expiresIn: 2 * HOUR })
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ password: "t2", expiresIn: 2 * HOUR });
    const { client } = setup(getPassword);
    await vi.advanceTimersByTimeAsync(0);
    client.accept();

    await vi.advanceTimersByTimeAsync(HOUR * 1000);
    expect(getPassword).toHaveBeenCalledTimes(2);
    expect(client.ends).toBe(0);
    expect(client.connected).toBe(true);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(getPassword).toHaveBeenCalledTimes(3);
    expect(client.ends).toBe(1);
  });

  it("被 broker 以认证失败拒绝后，重连前先换 token", async () => {
    let n = 0;
    const getPassword = vi.fn(() => {
      n += 1;
      return Promise.resolve({ password: `t${n}`, expiresIn: 25 * HOUR });
    });
    const { client } = setup(getPassword);
    await vi.advanceTimersByTimeAsync(0);
    client.reject(134);
    await vi.advanceTimersByTimeAsync(3000);
    expect(client.connects).toEqual(["t1", "t2"]);
  });

  it("网络断开后重连沿用还新鲜的 token", async () => {
    const getPassword = vi.fn(async () => ({
      password: "t1",
      expiresIn: 25 * HOUR,
    }));
    const { client } = setup(getPassword);
    await vi.advanceTimersByTimeAsync(0);
    client.accept();
    client.drop();
    await vi.advanceTimersByTimeAsync(3000);
    expect(getPassword).toHaveBeenCalledTimes(1);
    expect(client.connects).toEqual(["t1", "t1"]);
  });

  it("接上原会话时不重新订阅，没接上时重新订阅", async () => {
    const { connection, client } = setup();
    await vi.advanceTimersByTimeAsync(0);
    await connection.subscribe("a/#", vi.fn());
    client.accept(false);
    expect(client.subscribed).toEqual(["a/#"]);
    client.drop();
    await vi.advanceTimersByTimeAsync(3000);
    client.accept(true);
    expect(client.subscribed).toEqual(["a/#"]);
  });

  it("关闭后不再重连", async () => {
    const { connection, client } = setup();
    await vi.advanceTimersByTimeAsync(0);
    client.accept();
    await connection.close();
    client.emit("close");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(client.connects).toHaveLength(1);
  });
});
