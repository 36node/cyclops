import { NextResponse } from "next/server";
import { z } from "zod";

import { triggerHookAndRespond } from "../trigger";

type Params = { params: Promise<{ hookToken: string }> };

// 卸载复用最后一次成功部署的变量，不接受 overrides
const bodySchema = z.object({}).strict();

export async function POST(request: Request, { params }: Params) {
  const { hookToken } = await params;

  try {
    const raw = (await request.text()).trim();
    bodySchema.parse(raw ? JSON.parse(raw) : {});
  } catch (error) {
    return NextResponse.json(
      {
        code: "INVALID_REQUEST_BODY",
        error:
          error instanceof z.ZodError
            ? "卸载请求体必须为空或空对象 {}"
            : "请求体不是合法 JSON 或不符合 schema",
      },
      { status: 400 }
    );
  }

  return triggerHookAndRespond({ action: "uninstall", hookToken });
}
