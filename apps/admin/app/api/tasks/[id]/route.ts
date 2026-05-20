import { getTask } from "@repo/services/task";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export const GET = async (_request: Request, { params }: Params) => {
  try {
    const { id } = await params;
    const task = await getTask(id);

    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    return NextResponse.json(task);
  } catch (error) {
    console.error("Get task failed:", error);
    return NextResponse.json({ error: "Failed to get task" }, { status: 500 });
  }
};
