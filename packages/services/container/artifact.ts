import type { Query } from "../types";
import type { Artifact, HarborArtifact, Tag } from "./types";
import { harborFetch } from "./utils";

function toArtifact(raw: HarborArtifact): Artifact {
  return {
    digest: raw.digest,
    tags: raw.tags ? raw.tags.filter((t) => t.name).map((t) => t.name) : [],
    updatedAt: raw.push_time,
  };
}

async function fetchArtifacts(
  projectName: string,
  repoName: string,
  query: Query
): Promise<HarborArtifact[]> {
  const { sort = "-push_time", size = 10, page = 1 } = query;
  const encodedRepoName = encodeURIComponent(repoName);
  const data = await harborFetch<HarborArtifact[]>(
    `/projects/${projectName}/repositories/${encodedRepoName}/artifacts?with_tag=true&page_size=${size}&page=${page}&sort=${sort}`
  );
  return data;
}

/**
 * 获取仓库下的 artifact 列表
 * @param projectName Harbor 项目名
 * @param repoName 仓库名
 * @param query 查询参数
 */
export async function listArtifacts(
  projectName: string,
  repoName: string,
  query: Query
): Promise<Artifact[]> {
  const data = await fetchArtifacts(projectName, repoName, query);
  return data.map(toArtifact);
}

/**
 * 获取仓库下的 tag 列表
 * @param projectName Harbor 项目名
 * @param repoName 仓库名
 * @param query 查询参数
 */
export async function listTags(
  projectName: string,
  repoName: string,
  query: Query
): Promise<Tag[]> {
  const data = await fetchArtifacts(projectName, repoName, query);
  return data.flatMap((a) =>
    a.tags?.length
      ? a.tags
          .filter((t) => t.name)
          .map((t) => {
            const { digest, push_time } = a;
            return {
              digest,
              updatedAt: push_time,
              name: t.name,
              refCount: 0,
            };
          })
      : []
  );
}
