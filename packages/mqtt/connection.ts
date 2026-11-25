import mqtt, { type IClientOptions, type MqttClient } from "mqtt";

/**
 * 独立的 MQTT 连接（MQTT 5），给 cyclops ↔ agent 控制通道用。
 *
 * 和 client.ts 的全局单例不同：调用方自己持有连接，可以设置 clientId、遗嘱消息、
 * 消息过期时间；也不读 @repo/config，agent 可以直接打包使用。
 */

export type MqttConnectionOptions = {
  url: string;
  username?: string;
  password?: string;
  clientId: string;
  /** 遗嘱消息：连接异常断开时由 broker 发布 */
  will?: { topic: string; payload: string; retain?: boolean };
  onConnect?: () => void | Promise<void>;
};

export type MqttConnectionMessage = {
  topic: string;
  payload: string;
  retain: boolean;
};

export type MqttConnectionPublishOptions = {
  qos?: 0 | 1;
  retain?: boolean;
  /** MQTT 5 消息过期时间（秒），过期后 broker 不再投递 */
  expirySeconds?: number;
};

type Handler = (message: MqttConnectionMessage) => void | Promise<void>;

/** 按 MQTT 规范匹配 topic：`+` 匹配单层，`#` 匹配剩余所有层 */
export function matchTopicFilter(filter: string, topic: string): boolean {
  const filterParts = filter.split("/");
  const topicParts = topic.split("/");

  for (let i = 0; i < filterParts.length; i++) {
    const part = filterParts[i];
    if (part === "#") {
      return true;
    }
    if (i >= topicParts.length) {
      return false;
    }
    if (part !== "+" && part !== topicParts[i]) {
      return false;
    }
  }

  return filterParts.length === topicParts.length;
}

export class MqttConnection {
  readonly client: MqttClient;
  private readonly handlers: { filter: string; handler: Handler }[] = [];

  constructor(options: MqttConnectionOptions) {
    const clientOptions: IClientOptions = {
      protocolVersion: 5,
      clientId: options.clientId,
      username: options.username,
      password: options.password,
      clean: true,
      reconnectPeriod: 3000,
      connectTimeout: 10_000,
      // 遗嘱消息在 1.5 倍 keepalive 后触发，决定离线检测的延迟
      keepalive: 20,
      // 订阅由本类在每次连上时重新发起（见 resubscribeAll），不用 mqtt.js 自带的恢复：
      // 它只恢复成功过的订阅，首次连接失败时发出的订阅会丢
      resubscribe: false,
    };
    if (options.will) {
      clientOptions.will = {
        topic: options.will.topic,
        payload: options.will.payload,
        qos: 1,
        retain: options.will.retain ?? false,
      };
    }

    this.client = mqtt.connect(options.url, clientOptions);

    this.client.on("connect", () => {
      this.resubscribeAll();
      Promise.resolve(options.onConnect?.()).catch((error: unknown) => {
        console.error("[mqtt] onConnect failed", error);
      });
    });
    this.client.on("error", (error) => {
      console.error("[mqtt] connection error:", error.message);
    });
    this.client.on("message", (topic, payload, packet) => {
      for (const { filter, handler } of this.handlers) {
        if (!matchTopicFilter(filter, topic)) {
          continue;
        }
        Promise.resolve(
          handler({ topic, payload: payload.toString(), retain: packet.retain })
        ).catch((error: unknown) => {
          console.error(`[mqtt] handler failed for ${topic}`, error);
        });
      }
    });
  }

  get connected(): boolean {
    return this.client.connected;
  }

  /**
   * 订阅一个 topic。立即返回：broker 暂时连不上（或还没通过认证）时不会报错也不会挂住，
   * 连上之后自动订阅，每次重连都会重新订阅。
   */
  subscribe(filter: string, handler: Handler): Promise<void> {
    this.handlers.push({ filter, handler });
    if (this.client.connected) {
      this.sendSubscribe(filter);
    }
    return Promise.resolve();
  }

  private sendSubscribe(filter: string) {
    this.client.subscribeAsync(filter, { qos: 1 }).catch((error: unknown) => {
      console.error(
        `[mqtt] subscribe ${filter} failed:`,
        error instanceof Error ? error.message : error
      );
    });
  }

  private resubscribeAll() {
    for (const filter of new Set(this.handlers.map((item) => item.filter))) {
      this.sendSubscribe(filter);
    }
  }

  async publish(
    topic: string,
    payload: string,
    options: MqttConnectionPublishOptions = {}
  ): Promise<void> {
    await this.client.publishAsync(topic, payload, {
      qos: options.qos ?? 1,
      retain: options.retain ?? false,
      properties:
        options.expirySeconds === undefined
          ? undefined
          : { messageExpiryInterval: options.expirySeconds },
    });
  }

  async close(): Promise<void> {
    await this.client.endAsync();
  }
}
