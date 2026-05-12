import {
  getTestHarnessStorageNodes,
  setTestHarnessStorageNodes,
} from "@repo/services/cyclops";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

function readNodesFromBody(body: unknown) {
  if (Array.isArray(body)) {
    return body;
  }
  if (
    typeof body === "object" &&
    body !== null &&
    Array.isArray((body as { nodes?: unknown }).nodes)
  ) {
    return (body as { nodes: unknown[] }).nodes;
  }
  throw new ZodError([
    {
      code: "custom",
      message: "Body must be an array or an object with a nodes array",
      path: ["nodes"],
    },
  ]);
}

export async function GET() {
  const nodes = await getTestHarnessStorageNodes();
  return NextResponse.json({ nodes });
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const nodes = await setTestHarnessStorageNodes(readNodesFromBody(body));

    return NextResponse.json({ nodes });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { issues: error.issues, message: "Invalid test harness storage nodes" },
        { status: 400 }
      );
    }

    throw error;
  }
}
