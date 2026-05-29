import {
  ApplicationTaskNotFoundError,
  getApplicationDeployTask,
  streamApplicationDeployTaskLogs,
} from "@repo/services/cyclops";

import { requireSession } from "@/lib/require-session";

type Params = { params: Promise<{ appId: string; id: string }> };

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

export async function GET(request: Request, { params }: Params) {
  const gate = await requireSession();
  if (!gate.ok) {
    return gate.response;
  }

  const { appId, id } = await params;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        await getApplicationDeployTask({ appId, taskId: id });

        for await (const chunk of streamApplicationDeployTaskLogs({
          appId,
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
        if (error instanceof ApplicationTaskNotFoundError) {
          controller.enqueue(
            encodeSseEvent(
              "error",
              JSON.stringify({ code: "NOT_FOUND", status: 404 })
            )
          );
        } else {
          console.error("Stream application deploy task logs failed:", error);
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
