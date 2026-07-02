import { NextResponse } from "next/server";
import z from "zod";

import { listApplications } from "@/features/application";
import { requireRunnerToken } from "@/lib/require-runner-token";

export const runtime = "nodejs";

const FILTER_QUERY_PATTERN = /^filter\[([^\]]+)\]$/;

const applicationListQuerySchema = z
  .object({
    filter: z
      .object({
        id: z.string().min(1).optional(),
        namespace: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

function toZodIssuePath(path: readonly PropertyKey[]) {
  return path.length > 0 ? path.map(String).join(".") : "root";
}

function toZodIssueDetails(error: z.ZodError) {
  return Object.fromEntries(
    error.issues.map((issue) => [toZodIssuePath(issue.path), issue.message])
  );
}

function parseListApplicationsQuery(searchParams: URLSearchParams) {
  const query: Record<string, unknown> & { filter?: Record<string, unknown> } =
    {};

  for (const [key, value] of searchParams) {
    const filterMatch = key.match(FILTER_QUERY_PATTERN);
    if (filterMatch?.[1]) {
      query.filter ??= {};
      const filterKey = filterMatch[1];
      query.filter[filterKey] =
        query.filter[filterKey] === undefined
          ? value
          : [query.filter[filterKey], value];
      continue;
    }

    query[key] = value;
  }

  return applicationListQuerySchema.safeParse(query);
}

function invalidQueryResponse(error: z.ZodError) {
  return NextResponse.json(
    {
      code: "INVALID_QUERY",
      details: toZodIssueDetails(error),
      error: "查询参数不合法",
    },
    { status: 400 }
  );
}

export async function GET(request: Request) {
  const gate = requireRunnerToken(request);
  if (!gate.ok) {
    return gate.response;
  }

  const { searchParams } = new URL(request.url);
  const query = parseListApplicationsQuery(searchParams);
  if (!query.success) {
    return invalidQueryResponse(query.error);
  }

  try {
    const applications = await listApplications({ filter: query.data.filter });
    return NextResponse.json({ applications });
  } catch (error) {
    console.error("List applications (runner api) failed:", error);
    return NextResponse.json(
      { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
      { status: 500 }
    );
  }
}
