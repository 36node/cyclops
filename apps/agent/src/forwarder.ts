import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

/**
 * 观测数据的本地转发（ADR-0002 第 7 条）：同集群的 Alloy 把指标和日志写到这里，
 * agent 带上自己的凭证转给 cyclops 的网关。这样凭证只在 agent 手里，Alloy 不需要。
 * agent 不解析、不缓存数据；网关不可用时返回 5xx，由 Alloy 的 WAL 负责重试。
 */

/** 只转发这两个写入接口，其他路径一律 404 */
const PATHS = new Set(["/api/v1/write", "/loki/api/v1/push"]);
const PASS_HEADERS = [
  "content-type",
  "content-encoding",
  "x-prometheus-remote-write-version",
  "user-agent",
];
const MAX_BODY_BYTES = 8_000_000;
const TIMEOUT_MS = 20_000;

export type ForwarderOptions = {
  gatewayUrl: string;
  username: string;
  password: string;
  host: string;
  port: number;
  fetch?: typeof fetch;
};

function send(response: ServerResponse, status: number, body: string) {
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  response.end(body);
}

async function readBody(request: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

const TRAILING_SLASHES = /\/+$/;

function passHeaders(request: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of PASS_HEADERS) {
    const value = request.headers[name];
    if (typeof value === "string") {
      headers[name] = value;
    }
  }
  return headers;
}

/** 不转发的请求：返回要回应的状态码和说明 */
function rejection(request: IncomingMessage, path: string) {
  if (path === "/healthz") {
    return { status: 200, message: "ok" };
  }
  if (!PATHS.has(path)) {
    return { status: 404, message: "not found" };
  }
  if (request.method !== "POST") {
    return { status: 405, message: "只接受 POST" };
  }
  return null;
}

export function createForwardHandler(options: ForwarderOptions) {
  const doFetch = options.fetch ?? fetch;
  const base = options.gatewayUrl.replace(TRAILING_SLASHES, "");
  const authorization = `Basic ${Buffer.from(`${options.username}:${options.password}`).toString("base64")}`;

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const path = (request.url ?? "").split("?")[0] ?? "";
    const rejected = rejection(request, path);
    if (rejected) {
      send(response, rejected.status, rejected.message);
      return;
    }
    const body = await readBody(request);
    if (!body) {
      request.resume();
      send(response, 413, "请求体过大");
      return;
    }
    try {
      const upstream = await doFetch(`${base}${path}`, {
        method: "POST",
        headers: { ...passHeaders(request), authorization },
        body: new Uint8Array(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      send(response, upstream.status, (await upstream.text()).slice(0, 2000));
    } catch (error) {
      // 网关连不上：返回 502，Alloy 会重试
      send(
        response,
        502,
        `网关不可用: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  return (request: IncomingMessage, response: ServerResponse) => {
    handle(request, response).catch((error: unknown) => {
      console.error("[agent] forward failed:", error);
      if (!response.headersSent) {
        send(response, 500, "internal error");
      }
    });
  };
}

export function startForwarder(options: ForwarderOptions): Server {
  const server = createServer(createForwardHandler(options));
  server.listen(options.port, options.host, () => {
    console.log(
      `[agent] forwarding metrics and logs: ${options.host}:${options.port} -> ${options.gatewayUrl}`
    );
  });
  return server;
}
