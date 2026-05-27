import {
  ApplicationHookNotFoundError,
  ApplicationHookTaskNotFoundError,
  getApplicationHookTask,
  streamApplicationHookTaskLogs,
} from "@repo/services/cyclops";

type Params = { params: Promise<{ hookToken: string; id: string }> };

export const dynamic = "force-dynamic";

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

function jsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
    status,
  });
}

export async function GET(request: Request, { params }: Params) {
  const { hookToken, id } = await params;

  try {
    await getApplicationHookTask({ hookToken, taskId: id });
  } catch (error) {
    if (
      error instanceof ApplicationHookNotFoundError ||
      error instanceof ApplicationHookTaskNotFoundError
    ) {
      return jsonResponse({ code: "NOT_FOUND", error: "Not Found" }, 404);
    }

    console.error("Resolve application hook task before SSE failed:", error);
    return jsonResponse(
      { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
      500
    );
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of streamApplicationHookTaskLogs({
          hookToken,
          signal: request.signal,
          taskId: id,
        })) {
          if (chunk.kind === "event") {
            controller.enqueue(encodeSseEvent(chunk.event, chunk.data));
          } else {
            controller.enqueue(encodeSseComment(chunk.comment));
          }
        }
        controller.close();
      } catch (error) {
        if (
          error instanceof ApplicationHookNotFoundError ||
          error instanceof ApplicationHookTaskNotFoundError
        ) {
          controller.enqueue(
            encodeSseEvent(
              "error",
              JSON.stringify({ code: "NOT_FOUND", status: 404 })
            )
          );
        } else {
          console.error("Stream application hook task logs failed:", error);
          controller.enqueue(
            encodeSseEvent(
              "error",
              JSON.stringify({ code: "INTERNAL_SERVER_ERROR", status: 500 })
            )
          );
        }
        controller.close();
      }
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
