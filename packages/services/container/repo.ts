import { isEmpty } from "@repo/lib/lang";

import { normalizePagination } from "../pagination";
import { listArtifacts } from "./artifact";
import type { HarborRepo, ListRepoQuery, Paged, Repo } from "./types";
import { harborFetchPaged } from "./utils";

function toRepo(projectName: string, raw: HarborRepo): Repo {
  return {
    name: raw.name,
    projectName,
    tags: [],
    updatedAt: raw.update_time,
  };
}

export async function listRepos(
  projectName: string,
  query: ListRepoQuery
): Promise<Paged<Repo>> {
  const { name } = query;
  const { page, limit } = normalizePagination(query);

  const params = new URLSearchParams({
    page: String(page + 1), // Harbor API 页码从 1 开始
    page_size: String(limit),
  });

  if (name) {
    params.set("q", `name=~${name}`);
  }

  const { data, total } = await harborFetchPaged<HarborRepo>(
    `/projects/${projectName}/repositories?${params}`
  );

  const repos = await Promise.all(
    data.map(async (raw) => {
      const repo = toRepo(projectName, raw);
      const repoShortName = raw.name.split("/").slice(1).join("/");
      const artifacts = await listArtifacts(projectName, repoShortName, {
        size: 10,
      });
      // 将artifaces中的非空tag提取出来作为repo的tags，供前端展示用
      repo.tags = artifacts
        .filter((a) => !isEmpty(a.tags))
        .flatMap((a) => a.tags);
      return repo;
    })
  );

  return {
    data: repos,
    total,
  };
}
