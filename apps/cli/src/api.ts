/** cyclops 部署 API 的最小客户端 */
const TRAILING_SLASH = /\/$/;

export type ApiConfig = { url: string; token: string };

export function loadApiConfig(): ApiConfig {
  const url = process.env.CYCLOPS_URL;
  const token = process.env.CYCLOPS_TOKEN;
  if (!(url && token)) {
    throw new Error("需要设置环境变量 CYCLOPS_URL 和 CYCLOPS_TOKEN");
  }
  return { url: url.replace(TRAILING_SLASH, ""), token };
}

/** cyclops 返回的错误，带 HTTP 状态和错误码（如 TARGET_NOT_DEPLOYED） */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status: number, code: string | undefined) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(
  config: ApiConfig,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown
): Promise<T> {
  const response = await fetch(`${config.url}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${config.token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }

  if (!response.ok) {
    const failure = data as { error?: string; code?: string } | undefined;
    const message = failure?.error ?? text.slice(0, 200);
    throw new ApiError(
      `${method} ${path} 失败（${response.status}）: ${message}`,
      response.status,
      failure?.code
    );
  }
  return data as T;
}
