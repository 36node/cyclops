import type { IncomingMessage, ServerResponse } from "node:http";

import { compress, uncompress } from "snappyjs";

import { type Authenticate, AuthUnavailableError } from "./auth";
import { rewriteLokiPush, rewriteRemoteWrite } from "./rewrite";
import { WireError } from "./wire";

export type Upstream = {
  url: string;
  /** 转给上游时固定带上的请求头（认证、租户），不沿用采集端发来的 */
  headers: Record<string, string>;
};

export type HandlerOptions = {
  authenticate: Authenticate;
  prometheus?: Upstream;
  loki?: Upstream;
  maxBodyBytes: number;
  maxDecodedBytes: number;
  upstreamTimeoutMs: number;
  fetch?: typeof fetch;
  log?: (line: string) => void;
};

type Route = {
  upstream?: Upstream;
  rewrite: (body: Uint8Array, envId: string) => Uint8Array;
  /** 原样带给上游的请求头 */
  passHeaders: string[];
  name: string;
};

const MISCONFIGURED = new Set([401, 403, 404]);

/**
 * 上游的 401 / 403 / 404 说明网关自己配错了（认证、地址，或 Prometheus 没开 remote write 接收），
 * 不是发送方的问题：返回 502 让采集端把数据留着重试，而不是丢掉。
 * 其他状态码原样返回：采集端据此决定重试（5xx、429）还是丢弃（其他 4xx）。
 */
function toReply(result: { status: number; text: string }) {
  if (MISCONFIGURED.has(result.status)) {
    return {
      status: 502,
      text: `上游拒绝了网关的写入（${result.status}），检查网关配置`,
    };
  }
  return result;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(response: ServerResponse, status: number, body: string) {
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  response.end(body);
}

async function readBody(request: IncomingMessage, limit: number) {
  const declared = Number(request.headers["content-length"] ?? 0);
  if (declared > limit) {
    throw new HttpError(413, "请求体过大");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) {
      throw new HttpError(413, "请求体过大");
    }
    chunks.push(chunk as Buffer);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** snappy 块格式开头是解压后长度的 varint：解压前先看它，防止小请求炸出巨大的缓冲区 */
function declaredLength(body: Uint8Array): number {
  let value = 0;
  let scale = 1;
  for (let index = 0; index < 5; index++) {
    const byte = body[index];
    if (byte === undefined) {
      break;
    }
    value += (byte % 128) * scale;
    if (byte < 128) {
      return value;
    }
    scale *= 128;
  }
  throw new HttpError(400, "不是 snappy 压缩的请求体");
}

function decodeBody(body: Uint8Array, limit: number): Uint8Array {
  if (declaredLength(body) > limit) {
    throw new HttpError(413, "解压后的请求体过大");
  }
  try {
    return uncompress(body, limit);
  } catch {
    throw new HttpError(400, "snappy 解压失败");
  }
}

/** 只接受能改写的格式：snappy 压缩的 protobuf（remote write v1、Loki push） */
function assertContentType(request: IncomingMessage) {
  const type = (request.headers["content-type"] ?? "").toLowerCase();
  if (!type.startsWith("application/x-protobuf")) {
    throw new HttpError(415, "只接受 application/x-protobuf");
  }
  if (type.includes("proto=") && !type.includes("prometheus.writerequest")) {
    throw new HttpError(415, "不支持这个 remote write 版本");
  }
  const encoding = request.headers["content-encoding"];
  if (encoding && encoding !== "snappy") {
    throw new HttpError(415, "只接受 snappy 压缩");
  }
}

export function createHandler(options: HandlerOptions) {
  const doFetch = options.fetch ?? fetch;
  const log = options.log ?? console.log;

  const routes: Record<string, Route> = {
    "/api/v1/write": {
      name: "metrics",
      upstream: options.prometheus,
      rewrite: rewriteRemoteWrite,
      passHeaders: [
        "content-type",
        "x-prometheus-remote-write-version",
        "user-agent",
      ],
    },
    "/loki/api/v1/push": {
      name: "logs",
      upstream: options.loki,
      rewrite: rewriteLokiPush,
      passHeaders: ["content-type", "user-agent"],
    },
  };

  async function forward(
    route: Route & { upstream: Upstream },
    request: IncomingMessage,
    body: Uint8Array
  ): Promise<{ status: number; text: string }> {
    const headers: Record<string, string> = { "content-encoding": "snappy" };
    for (const name of route.passHeaders) {
      const value = request.headers[name];
      if (typeof value === "string") {
        headers[name] = value;
      }
    }
    Object.assign(headers, route.upstream.headers);
    try {
      const response = await doFetch(route.upstream.url, {
        method: "POST",
        headers,
        body: Buffer.from(body),
        signal: AbortSignal.timeout(options.upstreamTimeoutMs),
      });
      return {
        status: response.status,
        text: (await response.text()).slice(0, 2000),
      };
    } catch (error) {
      // 上游连不上：让采集端重试，不能当成功
      throw new HttpError(
        502,
        `上游不可用: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const path = (request.url ?? "").split("?")[0] ?? "";
    if (path === "/healthz") {
      send(response, 200, "ok");
      return;
    }
    const route = routes[path];
    if (!route) {
      throw new HttpError(404, "not found");
    }
    if (request.method !== "POST") {
      throw new HttpError(405, "只接受 POST");
    }

    const envId = await options.authenticate(request.headers.authorization);
    if (!envId) {
      response.setHeader("www-authenticate", 'Basic realm="cyclops-gateway"');
      throw new HttpError(401, "凭证无效");
    }
    if (!route.upstream) {
      throw new HttpError(503, `网关没有配置 ${route.name} 的写入地址`);
    }
    assertContentType(request);

    const raw = await readBody(request, options.maxBodyBytes);
    const rewritten = compress(
      route.rewrite(decodeBody(raw, options.maxDecodedBytes), envId)
    );
    const result = await forward(
      { ...route, upstream: route.upstream },
      request,
      rewritten
    );
    if (result.status >= 400) {
      log(
        `[gateway] ${route.name} env=${envId} upstream=${result.status} ${result.text.slice(0, 200)}`
      );
    }
    const reply = toReply(result);
    send(response, reply.status, reply.text);
  }

  return (request: IncomingMessage, response: ServerResponse) => {
    handle(request, response).catch((error: unknown) => {
      // 没读完的请求体不再接收
      request.resume();
      if (error instanceof HttpError) {
        send(response, error.status, error.message);
      } else if (error instanceof WireError) {
        send(response, 400, `请求体无法解析: ${error.message}`);
      } else if (error instanceof AuthUnavailableError) {
        log(`[gateway] ${error.message}`);
        send(response, 503, "凭证校验暂时不可用");
      } else {
        log(`[gateway] unexpected: ${String(error)}`);
        send(response, 500, "internal error");
      }
    });
  };
}
