import {
  type ListTaskQuery,
  listTasks,
  type TaskStatus,
  type TaskType,
} from "@repo/services/task";
import { NextResponse } from "next/server";

export const GET = async (request: Request) => {
  try {
    const { searchParams } = new URL(request.url);

    const query: ListTaskQuery = {
      page: searchParams.has("page")
        ? Number(searchParams.get("page"))
        : undefined,
      size: searchParams.has("size")
        ? Number(searchParams.get("size"))
        : undefined,
      type: (searchParams.get("type") as TaskType) ?? undefined,
      status: (searchParams.get("status") as TaskStatus) ?? undefined,
    };

    const result = await listTasks(query);
    return NextResponse.json(result);
  } catch (error) {
    console.error("List tasks failed:", error);
    return NextResponse.json(
      { error: "Failed to list tasks" },
      { status: 500 }
    );
  }
};
