import { normalizePagination } from "../pagination";
import { listArtifacts } from "./artifact";
import { isConfiguredProject, isWritableProject } from "./config";
import type {
  HarborArtifact,
  HarborRepo,
  ListRepoQuery,
  Paged,
  Repo,
} from "./types";
import { harborDelete, harborFetchPaged } from "./utils";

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
  if (!(await isConfiguredProject(projectName))) {
    return {
      data: [],
      total: 0,
    };
  }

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
      repo.tags = artifacts.filter((a) => a.tags.length).flatMap((a) => a.tags);
      return repo;
    })
  );

  return {
    data: repos,
    total,
  };
}

export async function deleteRepo(
  projectName: string,
  repoName: string
): Promise<void> {
  if (!(await isWritableProject(projectName))) {
    return;
  }

  const encodedRepoName = encodeURIComponent(repoName);
  await harborDelete(
    `/projects/${projectName}/repositories/${encodedRepoName}`
  );
}

/**
 * 判断仓库下是否还存在任意 tag。
 * 只需要 boolean，分页扫描到第一个 tag 即可停止。
 */
export async function hasAnyTag(
  projectName: string,
  repoName: string
): Promise<boolean> {
  if (!(await isConfiguredProject(projectName))) {
    return false;
  }

  const encodedRepoName = encodeURIComponent(repoName);
  const pageSize = 100;
  let page = 1;
  let read = 0;

  while (true) {
    const { data, total } = await harborFetchPaged<HarborArtifact>(
      `/projects/${projectName}/repositories/${encodedRepoName}/artifacts?with_tag=true&page_size=${pageSize}&page=${page}`
    );

    if (data.some((artifact) => artifact.tags?.some((tag) => tag.name))) {
      return true;
    }

    if (data.length === 0) {
      return false;
    }

    read += data.length;

    if ((total > 0 && read >= total) || data.length < pageSize) {
      return false;
    }

    page += 1;
  }
}
