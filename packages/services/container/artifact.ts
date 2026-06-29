import type { Query } from "../types";
import { isConfiguredProject, isWritableProject } from "./config";
import type { Artifact, HarborArtifact, Tag } from "./types";
import {
  harborDelete,
  harborFetch,
  harborFetchOrNull,
  harborFetchPaged,
} from "./utils";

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
  if (!(await isConfiguredProject(projectName))) {
    return [];
  }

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
  if (!(await isConfiguredProject(projectName))) {
    return [];
  }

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

/**
 * 删除指定 artifact 上的单个 tag。
 * reference 优先传 digest。
 *
 * 注意：Harbor **不会**在最后一个 tag 删除后自动回收 artifact；
 * 需要调用 `deleteArtifact` 显式删除 untagged artifact，否则将累积在仓库中。
 */
export async function deleteTag(
  projectName: string,
  repoName: string,
  reference: string,
  tagName: string
): Promise<void> {
  if (!(await isWritableProject(projectName))) {
    return;
  }

  const encodedRepoName = encodeURIComponent(repoName);
  const encodedReference = encodeURIComponent(reference);
  const encodedTagName = encodeURIComponent(tagName);

  await harborDelete(
    `/projects/${projectName}/repositories/${encodedRepoName}/artifacts/${encodedReference}/tags/${encodedTagName}`
  );
}

/**
 * 获取单个 artifact 详情（含 tag 列表）。
 * 对应 Harbor API：`GET /projects/{project_name}/repositories/{repository_name}/artifacts/{reference}?with_tag=true`
 *
 * 404 时返回 null（用于"读取可能已被并发删除的 artifact"）。
 */
export async function getArtifact(
  projectName: string,
  repoName: string,
  reference: string
): Promise<Artifact | null> {
  if (!(await isConfiguredProject(projectName))) {
    return null;
  }

  const encodedRepoName = encodeURIComponent(repoName);
  const encodedReference = encodeURIComponent(reference);

  const raw = await harborFetchOrNull<HarborArtifact>(
    `/projects/${projectName}/repositories/${encodedRepoName}/artifacts/${encodedReference}?with_tag=true`
  );

  return raw ? toArtifact(raw) : null;
}

/**
 * 删除指定 artifact（含其全部 tag 与底层 manifest 引用）。
 * 对应 Harbor API：`DELETE /projects/{project_name}/repositories/{repository_name}/artifacts/{reference}`
 */
export async function deleteArtifact(
  projectName: string,
  repoName: string,
  reference: string
): Promise<void> {
  if (!(await isWritableProject(projectName))) {
    return;
  }

  const encodedRepoName = encodeURIComponent(repoName);
  const encodedReference = encodeURIComponent(reference);

  await harborDelete(
    `/projects/${projectName}/repositories/${encodedRepoName}/artifacts/${encodedReference}`
  );
}

/**
 * 分页扫描仓库下所有 untagged artifact 的 digest。
 * 用于 `deleteRepo` 前的"清场"步骤，清理历史 CI 反复覆盖留下的 untagged sha256。
 *
 * `listArtifacts` 已在展示层过滤掉 untagged，反向不可用，所以这里独立分页扫描。
 */
export async function listUntaggedDigests(
  projectName: string,
  repoName: string
): Promise<string[]> {
  if (!(await isConfiguredProject(projectName))) {
    return [];
  }

  const encodedRepoName = encodeURIComponent(repoName);
  const pageSize = 100;
  const digests: string[] = [];
  let page = 1;
  let read = 0;

  while (true) {
    const { data, total } = await harborFetchPaged<HarborArtifact>(
      `/projects/${projectName}/repositories/${encodedRepoName}/artifacts?with_tag=true&page_size=${pageSize}&page=${page}`
    );

    for (const artifact of data) {
      const hasTag = artifact.tags?.some((t) => t.name);
      if (!hasTag) {
        digests.push(artifact.digest);
      }
    }

    if (data.length === 0) {
      return digests;
    }

    read += data.length;

    if ((total > 0 && read >= total) || data.length < pageSize) {
      return digests;
    }

    page += 1;
  }
}
