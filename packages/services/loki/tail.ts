import WebSocket from "ws";

import { buildLokiHeaders, buildLokiUrl } from "./client";
import type { LogEntry } from "./types";

type LokiTailStream = {
  stream: Record<string, string>;
  values: [string, string][];
};

type LokiTailMessage = {
  streams?: LokiTailStream[];
};

function toWebSocketUrl(url: URL): string {
  if (url.protocol === "https:") {
    url.protocol = "wss:";
  } else {
    url.protocol = "ws:";
  }
  return url.toString();
}

function headersToRecord(
  headers: HeadersInit | undefined
): Record<string, string> | undefined {
  if (!headers) {
    return;
  }
  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries());
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }
  return headers as Record<string, string>;
}

function parseTailEntries(data: string): LogEntry[] {
  const parsed = JSON.parse(data) as LokiTailMessage;
  const entries: LogEntry[] = [];
  for (const stream of parsed.streams ?? []) {
    for (const [tsNs, line] of stream.values) {
      entries.push({ line, stream: stream.stream, tsNs });
    }
  }
  return entries;
}

export async function* tailLogs(input: {
  query: string;
  startNs?: string;
  signal?: AbortSignal;
}): AsyncGenerator<LogEntry> {
  const params: Record<string, string> = { query: input.query };
  if (input.startNs) {
    params.start = input.startNs;
  }

  const url = buildLokiUrl("/loki/api/v1/tail", params);
  const socket = new WebSocket(toWebSocketUrl(url), {
    headers: headersToRecord(buildLokiHeaders()),
  });

  const queue: LogEntry[] = [];
  let closed = false;
  let failure: Error | null = null;
  let notify: (() => void) | null = null;

  const wake = () => {
    notify?.();
    notify = null;
  };

  const close = () => {
    if (
      socket.readyState === WebSocket.CONNECTING ||
      socket.readyState === WebSocket.OPEN
    ) {
      socket.close();
    }
  };

  const abort = () => {
    closed = true;
    close();
    wake();
  };

  if (input.signal?.aborted) {
    abort();
  }
  input.signal?.addEventListener("abort", abort, { once: true });

  socket.on("message", (data) => {
    try {
      const text = typeof data === "string" ? data : data.toString("utf8");
      queue.push(...parseTailEntries(text));
      wake();
    } catch (error) {
      failure = error instanceof Error ? error : new Error("Parse tail failed");
      wake();
    }
  });
  socket.on("error", () => {
    failure = new Error("Loki tail WebSocket failed");
    wake();
  });
  socket.on("close", () => {
    closed = true;
    wake();
  });

  try {
    while (!(closed && queue.length === 0)) {
      if (failure) {
        throw failure;
      }
      const next = queue.shift();
      if (next) {
        yield next;
        continue;
      }
      await new Promise<void>((resolve) => {
        notify = resolve;
      });
    }
  } finally {
    input.signal?.removeEventListener("abort", abort);
    close();
  }
}
