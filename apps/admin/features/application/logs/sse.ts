import { env } from "@repo/services/env";
import type { LogEntry } from "@repo/services/loki";

const LINE_BREAK_PATTERN = /\r?\n/;
const encoder = new TextEncoder();

function encodeSseEvent(event: string, data: string): Uint8Array {
  const dataLines = data
    .split(LINE_BREAK_PATTERN)
    .map((line) => `data: ${line}`)
    .join("\n");
  return encoder.encode(`event: ${event}\n${dataLines}\n\n`);
}

function encodeSseComment(comment: string): Uint8Array {
  return encoder.encode(`: ${comment}\n\n`);
}

function enqueue(
  controller: ReadableStreamDefaultController<Uint8Array>,
  chunk: Uint8Array
) {
  try {
    controller.enqueue(chunk);
    return true;
  } catch {
    return false;
  }
}

function closeController(
  controller: ReadableStreamDefaultController<Uint8Array>
) {
  try {
    controller.close();
  } catch {
    // The stream may already be closed by the client disconnecting.
  }
}

export function streamLogEntriesAsSse(input: {
  request: Request;
  open: (signal: AbortSignal) => Promise<AsyncGenerator<LogEntry> | null>;
}): Response {
  const abortController = new AbortController();
  const abort = () => abortController.abort();
  input.request.signal.addEventListener("abort", abort, { once: true });

  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let maxAge: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    if (maxAge) {
      clearTimeout(maxAge);
      maxAge = null;
    }
    input.request.signal.removeEventListener("abort", abort);
    abortController.abort();
  };

  const startHeartbeat = (
    controller: ReadableStreamDefaultController<Uint8Array>
  ) => {
    heartbeat = setInterval(() => {
      if (!enqueue(controller, encodeSseComment("heartbeat"))) {
        cleanup();
        closeController(controller);
      }
    }, env.LOKI_TAIL_SSE_HEARTBEAT_MS);
  };

  const startMaxAgeTimer = (
    controller: ReadableStreamDefaultController<Uint8Array>
  ) => {
    maxAge = setTimeout(() => {
      enqueue(
        controller,
        encodeSseEvent("end", JSON.stringify({ reason: "max_age" }))
      );
      cleanup();
      closeController(controller);
    }, env.LOKI_TAIL_SSE_MAX_AGE_MS);
  };

  const writeStreamEntries = async (
    controller: ReadableStreamDefaultController<Uint8Array>,
    entries: AsyncGenerator<LogEntry>
  ) => {
    for await (const entry of entries) {
      if (abortController.signal.aborted) {
        break;
      }
      if (!enqueue(controller, encodeSseEvent("log", JSON.stringify(entry)))) {
        break;
      }
    }
  };

  const writeError = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    code: string
  ) => {
    enqueue(controller, encodeSseEvent("error", JSON.stringify({ code })));
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      startHeartbeat(controller);
      startMaxAgeTimer(controller);

      try {
        const entries = await input.open(abortController.signal);
        if (!entries) {
          writeError(controller, "NOT_FOUND");
          cleanup();
          closeController(controller);
          return;
        }

        await writeStreamEntries(controller, entries);
      } catch (error) {
        if (!abortController.signal.aborted) {
          console.error("Stream application logs failed:", error);
          writeError(controller, "INTERNAL_SERVER_ERROR");
        }
      } finally {
        cleanup();
        closeController(controller);
      }
    },
    cancel() {
      abortController.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}
