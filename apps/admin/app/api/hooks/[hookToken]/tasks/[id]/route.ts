import {
  ApplicationHookNotFoundError,
  ApplicationHookTaskNotFoundError,
  getApplicationHookTask,
} from "@repo/services/cyclops";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ hookToken: string; id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { hookToken, id } = await params;

  try {
    const task = await getApplicationHookTask({ hookToken, taskId: id });
    return NextResponse.json({
      createdAt: task.createdAt,
      finishedAt: task.finishedAt,
      id: task.id,
      startedAt: task.startedAt,
      status: task.status,
      type: task.type,
      updatedAt: task.updatedAt,
    });
  } catch (error) {
    if (
      error instanceof ApplicationHookNotFoundError ||
      error instanceof ApplicationHookTaskNotFoundError
    ) {
      return NextResponse.json(
        { code: "NOT_FOUND", error: "Not Found" },
        { status: 404 }
      );
    }

    console.error("Get application hook task failed:", error);
    return NextResponse.json(
      { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
      { status: 500 }
    );
  }
}
