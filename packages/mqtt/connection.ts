import mqtt, { type IClientOptions, type MqttClient } from "mqtt";

/**
 * 独立的 MQTT 连接（MQTT 5），给 cyclops ↔ agent 控制通道用。
 *
 * 和 client.ts 的全局单例不同：调用方自己持有连接，可以设置 clientId、遗嘱消息、
 * 消息过期时间；也不读 @repo/config，agent 可以直接打包使用。
 *
 * 密码可以是会过期的 JWT（ADR-0008）：每次连接前确认手里的 token 还新鲜，
 * 快到期时取新的，再正常断开、重连。会话是持久的，重连时订阅和未收的消息都还在。
 */

export type MqttCredential = {
  password: string;
  /** 剩余有效秒数。不填表示不会过期（静态密码） */
  expiresIn?: number;
};

export type MqttConnectionOptions = {
  url: string;
  username?: string;
  /** 静态密码。和 getPassword 二选一 */
  password?: string;
  /** 取连接用的密码（如换一个 JWT）。首次连接、快到期、被 broker 拒绝后会再调 */
  getPassword?: () => Promise<MqttCredential>;
  clientId: string;
  /** 遗嘱消息：连接异常断开、几秒内没接上原来的会话时由 broker 发布 */
  will?: { topic: string; payload: string; retain?: boolean };
  onConnect?: () => void | Promise<void>;
  /** 剩这么多秒时换新密码，默认 1 小时 */
  refreshBeforeSeconds?: number;
  /** 换密码失败后多久再试，默认 5 分钟。旧密码还能用，连接不动 */
  refreshRetryMs?: number;
  /** 测试用：替换 mqtt.connect */
  connect?: (url: string, options: IClientOptions) => MqttClient;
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

/** 断开后多久重连 */
const RECONNECT_MS = 3000;
/** 断开后 broker 保留会话（订阅、未投递的 QoS 1 消息）的时间 */
const SESSION_EXPIRY_SECONDS = 120;
/** 遗嘱延迟：换 token 重连、网络闪断时不误报离线 */
const WILL_DELAY_SECONDS = 5;
const DEFAULT_REFRESH_BEFORE_SECONDS = 3600;
const DEFAULT_REFRESH_RETRY_MS = 5 * 60 * 1000;
/** CONNACK 原因码：用户名或密码错误、未授权 */
const AUTH_FAILURE_CODES = new Set([134, 135]);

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

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class MqttConnection {
  readonly client: MqttClient;
  private readonly handlers: { filter: string; handler: Handler }[] = [];
  private readonly options: MqttConnectionOptions;
  /** 当前密码到期的时间（毫秒）；undefined 表示不会过期 */
  private expiresAt: number | undefined;
  /** getPassword 至少成功过一次 */
  private hasPassword = false;
  /** 上次连接被 broker 以认证失败拒绝，重连前必须换密码 */
  private rejected = false;
  /** 为了换密码主动断开的，断开后马上重连 */
  private rotating = false;
  private closing = false;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: MqttConnectionOptions) {
    this.options = options;
    const clientOptions: IClientOptions = {
      protocolVersion: 5,
      clientId: options.clientId,
      username: options.username,
      password: options.password,
      // 持久会话：断开后 broker 保留订阅和未投递的消息，换 token 重连不丢指令
      clean: false,
      properties: { sessionExpiryInterval: SESSION_EXPIRY_SECONDS },
      // 重连由本类负责（scheduleReconnect）：重连前可能要先换密码，mqtt.js 的自动重连做不到
      reconnectPeriod: 0,
      manualConnect: true,
      connectTimeout: 10_000,
      // 遗嘱消息在 1.5 倍 keepalive 后触发，决定离线检测的延迟
      keepalive: 20,
      // 订阅由本类在没有接上原会话时重新发起（见 resubscribeAll），不用 mqtt.js 自带的恢复：
      // 它只恢复成功过的订阅，首次连接失败时发出的订阅会丢
      resubscribe: false,
    };
    if (options.will) {
      clientOptions.will = {
        topic: options.will.topic,
        payload: options.will.payload,
        qos: 1,
        retain: options.will.retain ?? false,
        properties: { willDelayInterval: WILL_DELAY_SECONDS },
      };
    }

    this.client = (options.connect ?? mqtt.connect)(options.url, clientOptions);

    this.client.on("connect", (connack) => {
      this.rejected = false;
      // 接上了原来的会话，broker 还记得订阅；否则（首次连接、会话已过期）重新订阅
      if (!connack.sessionPresent) {
        this.resubscribeAll();
      }
      Promise.resolve(options.onConnect?.()).catch((error: unknown) => {
        console.error("[mqtt] onConnect failed", error);
      });
    });
    this.client.on("error", (error) => {
      const code = (error as { code?: unknown }).code;
      if (typeof code === "number" && AUTH_FAILURE_CODES.has(code)) {
        this.rejected = true;
      }
      // 关闭过程中的报错（如断开后才到的消息回不了 PUBACK）没有影响，不打日志
      if (!this.closing) {
        console.error("[mqtt] connection error:", error.message);
      }
    });
    this.client.on("close", () => {
      this.scheduleReconnect(this.rotating ? 0 : RECONNECT_MS);
      this.rotating = false;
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

    this.open().catch((error: unknown) => {
      console.error("[mqtt] connect failed:", describe(error));
      this.scheduleReconnect(RECONNECT_MS);
    });
  }

  get connected(): boolean {
    return this.client.connected;
  }

  private get refreshBeforeMs(): number {
    return (
      (this.options.refreshBeforeSeconds ?? DEFAULT_REFRESH_BEFORE_SECONDS) *
      1000
    );
  }

  /** 密码不会过期，或者离到期还早 */
  private get passwordFresh(): boolean {
    return (
      this.expiresAt === undefined ||
      this.expiresAt - Date.now() > this.refreshBeforeMs
    );
  }

  private async open(): Promise<void> {
    const stale = !(this.hasPassword && this.passwordFresh) || this.rejected;
    if (this.options.getPassword && stale) {
      await this.refreshPassword();
    }
    if (this.closing) {
      return;
    }
    if (this.client.disconnected || this.client.disconnecting) {
      // 主动 end() 过（换密码）：mqtt.js 已关掉旧的消息存储，reconnect 会新建
      this.client.reconnect();
    } else {
      this.client.connect();
    }
  }

  private async refreshPassword(): Promise<void> {
    const getPassword = this.options.getPassword;
    if (!getPassword) {
      return;
    }
    const credential = await getPassword();
    this.client.options.password = credential.password;
    this.hasPassword = true;
    this.rejected = false;
    this.expiresAt =
      credential.expiresIn === undefined
        ? undefined
        : Date.now() + credential.expiresIn * 1000;
    this.scheduleRefresh();
  }

  private scheduleRefresh(delayMs?: number) {
    clearTimeout(this.refreshTimer);
    if (this.expiresAt === undefined || this.closing) {
      return;
    }
    const due = Math.max(
      0,
      delayMs ?? this.expiresAt - this.refreshBeforeMs - Date.now()
    );
    this.refreshTimer = setTimeout(() => {
      this.rotate().catch((error: unknown) => {
        console.error("[mqtt] password refresh failed:", describe(error));
        this.scheduleRefresh(
          this.options.refreshRetryMs ?? DEFAULT_REFRESH_RETRY_MS
        );
      });
    }, due);
  }

  /**
   * 到期前换密码：拿到新的才正常断开，close 事件里立刻用新密码重连。
   * 正常断开不触发遗嘱；持久会话让断开期间的消息在重连后补发。
   */
  private async rotate(): Promise<void> {
    await this.refreshPassword();
    if (this.closing || !this.client.connected) {
      return;
    }
    this.rotating = true;
    this.client.end(false);
  }

  private scheduleReconnect(delayMs: number) {
    if (this.closing || this.reconnectTimer) {
      return;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      this.open().catch((error: unknown) => {
        console.error("[mqtt] reconnect failed:", describe(error));
        this.scheduleReconnect(RECONNECT_MS);
      });
    }, delayMs);
  }

  /**
   * 订阅一个 topic。立即返回：broker 暂时连不上（或还没通过认证）时不会报错也不会挂住，
   * 连上之后自动订阅，没接上原会话的重连也会重新订阅。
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
      console.error(`[mqtt] subscribe ${filter} failed:`, describe(error));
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

  /** 关闭连接。会话随之结束：broker 不再保留订阅，遗嘱也不发布 */
  async close(): Promise<void> {
    this.closing = true;
    clearTimeout(this.refreshTimer);
    clearTimeout(this.reconnectTimer);
    await this.client.endAsync(false, {
      properties: { sessionExpiryInterval: 0 },
    });
  }
}
