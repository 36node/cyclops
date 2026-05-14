"use server";

import type { Query } from "@repo/services";
import { listTags } from "@repo/services/container";

export async function listTagsAction(
  projectName: string,
  repoName: string,
  query: Query
) {
  return await listTags(projectName, repoName, query);
}
