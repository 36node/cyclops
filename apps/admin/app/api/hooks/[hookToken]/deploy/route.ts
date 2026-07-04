import { NextResponse } from "next/server";
import { z } from "zod";

import { triggerHookAndRespond } from "../trigger";

type Params = { params: Promise<{ hookToken: string }> };

const bodySchema = z
  .object({
    overrides: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export async function POST(request: Request, { params }: Params) {
  const { hookToken } = await params;

  let parsedBody: z.infer<typeof bodySchema>;
  try {
    const raw = (await request.text()).trim();
    parsedBody = bodySchema.parse(raw ? JSON.parse(raw) : {});
  } catch (error) {
    return NextResponse.json(
      {
        code: "INVALID_REQUEST_BODY",
        error:
          error instanceof z.ZodError
            ? error.issues.map((issue) => issue.message).join("; ")
            : "请求体不是合法 JSON 或不符合 schema",
      },
      { status: 400 }
    );
  }

  return triggerHookAndRespond({
    action: "deploy",
    hookToken,
    overrides: parsedBody.overrides,
  });
}
