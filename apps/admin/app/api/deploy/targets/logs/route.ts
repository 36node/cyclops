import z from "zod";

import { assertScope, readLogs } from "@/features/deploy";
import { deployApi } from "@/lib/deploy-api";
import { parseOrThrow, targetRefSchema } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

const querySchema = targetRefSchema.extend({
  service: z.string().min(1).optional(),
  instance: z.string().min(1).optional(),
  tail: z.coerce.number().int().min(1).max(5000).default(200),
});

/** 读取已部署应用最近的日志（不跟随） */
export function GET(request: Request) {
  return deployApi(request, async (scope) => {
    const query = parseOrThrow(
      querySchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    assertScope(scope, query.appId, query.environmentId);
    const lines: string[] = [];
    await readLogs(query, (line) => lines.push(line));
    return { lines };
  });
}
