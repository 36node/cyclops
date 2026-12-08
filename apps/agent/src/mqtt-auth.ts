import { DEFAULT_TOPIC_ROOT } from "@repo/agent-protocol";
import type { MqttCredential } from "@repo/mqtt/connection";
import z from "zod";

/**
 * agent 连 MQTT 用的身份（ADR-0008）：用登记集群时签发的 `cya_` 凭证，在 cyclops 的
 * `/api/agent/mqtt-token` 换一个 25 小时的 JWT。接口地址按约定从 broker 地址推出，不用配置。
 *
 * 过渡期：控制端还没升级（接口返回 404）或推不出接口地址时，直接拿 `cya_` 凭证当密码，
 * 由 EMQX 回调 cyclops 校验，topic 前缀用默认的 cyclops。
 */

export const MQTT_TOKEN_PATH = "/api/agent/mqtt-token";

const tokenResponseSchema = z.object({
  token: z.string().min(1),
  expiresIn: z.number().int().positive(),
  topicRoot: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
});

/** 凭证无效、集群不存在或已吊销：重试没有用 */
export class MqttCredentialRejectedError extends Error {
  constructor() {
    super("cyclops 拒绝了这个 agent 凭证（无效、集群不存在或已吊销）");
    this.name = "MqttCredentialRejectedError";
  }
}

/** 控制端没有换 token 的接口（旧版本） */
class TokenEndpointMissingError extends Error {}

/**
 * 换 token 的地址：CYCLOPS_URL（本地开发时 broker 和 cyclops 不在一个地址）优先；
 * 否则和 broker 同一个域名：wss://<域名>/mqtt → https://<域名>/api/agent/mqtt-token。
 * broker 是 mqtt:// 这类 TCP 地址时推不出来，返回 undefined。
 */
export function mqttTokenUrl(input: {
  brokerUrl: string;
  cyclopsUrl?: string;
}): string | undefined {
  if (input.cyclopsUrl) {
    return new URL(MQTT_TOKEN_PATH, input.cyclopsUrl).toString();
  }
  const broker = new URL(input.brokerUrl);
  const protocol = { "ws:": "http:", "wss:": "https:" }[broker.protocol];
  if (!protocol) {
    return;
  }
  return `${protocol}//${broker.host}${MQTT_TOKEN_PATH}`;
}

export type MqttAuth = {
  /** topic 前缀，以控制端返回的为准 */
  topicRoot: string;
  /** 是否用的 JWT；false 表示过渡期的旧方式 */
  jwt: boolean;
  getPassword: () => Promise<MqttCredential>;
};

type FetchFn = typeof fetch;

async function exchange(
  url: string,
  username: string,
  password: string,
  doFetch: FetchFn
): Promise<z.infer<typeof tokenResponseSchema>> {
  const response = await doFetch(url, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404) {
    throw new TokenEndpointMissingError();
  }
  if (response.status === 401 || response.status === 403) {
    throw new MqttCredentialRejectedError();
  }
  if (!response.ok) {
    throw new Error(`换 MQTT token 失败：${url} 返回 ${response.status}`);
  }
  const parsed = tokenResponseSchema.safeParse(
    await response.json().catch(() => null)
  );
  if (!parsed.success) {
    throw new Error(`换 MQTT token 失败：${url} 返回的内容无法识别`);
  }
  return parsed.data;
}

const legacy = (password: string): MqttAuth => ({
  topicRoot: DEFAULT_TOPIC_ROOT,
  jwt: false,
  getPassword: () => Promise.resolve({ password }),
});

/**
 * 启动时换第一个 token，决定用 JWT 还是过渡期的旧方式。
 * 网络错误、控制端 5xx 时一直重试（agent 先于控制端起来很常见）；凭证被拒绝时直接报错。
 */
export async function resolveMqttAuth(input: {
  brokerUrl: string;
  cyclopsUrl?: string;
  username: string;
  password: string;
  fetch?: FetchFn;
  retryMs?: number;
  log?: (message: string) => void;
}): Promise<MqttAuth> {
  const doFetch = input.fetch ?? fetch;
  const log = input.log ?? console.warn;
  const url = mqttTokenUrl(input);
  if (!url) {
    log(
      `[agent] 从 ${input.brokerUrl} 推不出换 MQTT token 的地址，直接用凭证连接（旧方式）。设置 CYCLOPS_URL 可以改用 JWT`
    );
    return legacy(input.password);
  }

  for (;;) {
    try {
      const first = await exchange(
        url,
        input.username,
        input.password,
        doFetch
      );
      let pending: MqttCredential | undefined = {
        password: first.token,
        expiresIn: first.expiresIn,
      };
      return {
        topicRoot: first.topicRoot,
        jwt: true,
        getPassword: async () => {
          // 第一次连接用启动时换到的，之后每次都换新的
          if (pending) {
            const credential = pending;
            pending = undefined;
            return credential;
          }
          const next = await exchange(
            url,
            input.username,
            input.password,
            doFetch
          );
          if (next.topicRoot !== first.topicRoot) {
            log(
              `[agent] 控制端的 topic 前缀变了（${first.topicRoot} → ${next.topicRoot}），重启 agent 后生效`
            );
          }
          return { password: next.token, expiresIn: next.expiresIn };
        },
      };
    } catch (error) {
      if (error instanceof TokenEndpointMissingError) {
        log(
          `[agent] ${url} 不存在（控制端是旧版本），直接用凭证连接（旧方式）`
        );
        return legacy(input.password);
      }
      if (error instanceof MqttCredentialRejectedError) {
        throw error;
      }
      log(
        `[agent] ${error instanceof Error ? error.message : String(error)}，稍后重试`
      );
      await new Promise((resolve) =>
        setTimeout(resolve, input.retryMs ?? 10_000)
      );
    }
  }
}
