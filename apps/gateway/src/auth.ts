import { createHash } from "node:crypto";

import z from "zod";

const AGENT_PREFIX = "agent:";
const BASIC = /^Basic\s+(.+)$/i;
const ENV_ID = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const ALLOW_TTL_MS = 60_000;
const DENY_TTL_MS = 10_000;
const MAX_CACHE = 10_000;

const hookResponseSchema = z.object({
  result: z.string(),
  is_superuser: z.boolean().optional(),
});

/** 凭证校验的后端不可用。和「凭证不对」要区分开：这种情况要让采集端重试，不能丢数据 */
export class AuthUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthUnavailableError";
  }
}

export type Authenticate = (
  header: string | undefined
) => Promise<string | null>;

type AuthOptions = {
  url: string;
  token: string;
  timeoutMs: number;
  fetch?: typeof fetch;
  now?: () => number;
};

function parseBasic(header: string | undefined) {
  const encoded = header?.match(BASIC)?.[1];
  if (!encoded) {
    return null;
  }
  const decoded = Buffer.from(encoded, "base64").toString("utf8");
  const separator = decoded.lastIndexOf(":");
  // 用户名是 agent:<环境 id>，自己带冒号；密码里没有冒号
  if (separator <= 0) {
    return null;
  }
  return {
    username: decoded.slice(0, separator),
    password: decoded.slice(separator + 1),
  };
}

/**
 * 校验 agent 凭证，返回环境 id；凭证不对返回 null。
 * 身份只来自校验通过的用户名，不看请求里的其他内容。校验结果短时间缓存，吊销最多晚 1 分钟生效。
 */
export function createAuthenticator(options: AuthOptions): Authenticate {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { envId: string | null; expires: number }>();

  async function verify(username: string, password: string): Promise<boolean> {
    let response: Response;
    try {
      response = await doFetch(options.url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(options.timeoutMs),
      });
    } catch (error) {
      throw new AuthUnavailableError(
        `凭证校验接口不可用: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    if (!response.ok) {
      throw new AuthUnavailableError(`凭证校验接口返回 ${response.status}`);
    }
    const parsed = hookResponseSchema.safeParse(
      await response.json().catch(() => null)
    );
    if (!parsed.success) {
      throw new AuthUnavailableError("凭证校验接口返回的内容无法识别");
    }
    // cyclops 自己的服务账号（superuser）不是环境，不能用来写数据
    return parsed.data.result === "allow" && !parsed.data.is_superuser;
  }

  return async (header) => {
    const credentials = parseBasic(header);
    if (!credentials?.username.startsWith(AGENT_PREFIX)) {
      return null;
    }
    const envId = credentials.username.slice(AGENT_PREFIX.length);
    if (!ENV_ID.test(envId)) {
      return null;
    }

    const key = createHash("sha256")
      .update(`${credentials.username}\n${credentials.password}`)
      .digest("hex");
    const cached = cache.get(key);
    if (cached && cached.expires > now()) {
      return cached.envId;
    }

    const allowed = await verify(credentials.username, credentials.password);
    if (cache.size >= MAX_CACHE) {
      cache.clear();
    }
    cache.set(key, {
      envId: allowed ? envId : null,
      expires: now() + (allowed ? ALLOW_TTL_MS : DENY_TTL_MS),
    });
    return allowed ? envId : null;
  };
}
