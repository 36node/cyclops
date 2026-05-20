import {
  createTask,
  type ListTaskQuery,
  listTasks,
  TaskStatus,
  TaskType,
} from "@repo/services/task";
import { NextResponse } from "next/server";
import z from "zod";

import { pushImageSchema } from "@/features/container/schema";

const statusSchema = z
  .enum([
    TaskStatus.PENDING,
    TaskStatus.RUNNING,
    TaskStatus.SUCCEEDED,
    TaskStatus.ERROR,
  ])
  .optional();

const createTaskSchema = z.discriminatedUnion("type", [
  z.object({
    jobId: z.string().default(""),
    type: z.literal(TaskType.CONTAINER_IMAGE_PUSH),
    parameters: pushImageSchema,
    status: statusSchema,
  }),
  z.object({
    jobId: z.string().default(""),
    type: z.literal(TaskType.ANSIBLE_PLAYBOOK_APPLY),
    parameters: z.record(z.string(), z.string()),
    status: statusSchema,
  }),
]);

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

export const POST = async (request: Request) => {
  try {
    const body = await request.json();
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: z.treeifyError(parsed.error) },
        { status: 400 }
      );
    }
    const task = await createTask(parsed.data);
    return NextResponse.json(task, { status: 201 });
  } catch (error) {
    console.error("Create task failed:", error);
    return NextResponse.json(
      { error: "Failed to create task" },
      { status: 500 }
    );
  }
};
