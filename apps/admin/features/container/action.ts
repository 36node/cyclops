"use server";

import { TaskType } from "@repo/db";
import type { Query } from "@repo/services";
import {
  deleteArtifact,
  deleteRepo,
  deleteTag,
  getArtifact,
  hasAnyTag,
  isConfiguredProject,
  isWritableProject,
  listProjects,
  listTags,
  listUntaggedDigests,
} from "@repo/services/container";
import { getPlaybookImageTagRefCounts } from "@repo/services/cyclops";
import { createTask, getTask } from "@repo/services/task";

import { createAction } from "@/lib/action";
import type { PushImageInput } from "./schema";

type DeleteTagItem = { digest: string; name: string };

type DeleteTagsResult = {
  succeeded: DeleteTagItem[];
  failed: Array<DeleteTagItem & { error: string }>;
  repoDeleted: boolean;
  repoDeleteError?: string;
  /** 累计成功清理的 untagged artifact 数（含同 artifact 全删后立即清 + deleteRepo 前清场） */
  untaggedCleaned: number;
  /** untagged 清理路径上累计的错误信息（不阻断流程，仅汇报给 UI） */
  untaggedCleanupErrors: string[];
};

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function groupItemsByDigest(
  items: DeleteTagItem[]
): Map<string, DeleteTagItem[]> {
  const map = new Map<string, DeleteTagItem[]>();
  for (const item of items) {
    const list = map.get(item.digest);
    if (list) {
      list.push(item);
    } else {
      map.set(item.digest, [item]);
    }
  }
  return map;
}

// 删除某 artifact 选中的全部 tag；返回是否全部成功。失败项写入 result。
async function deleteSelectedTagsOfArtifact(
  projectName: string,
  repoShortName: string,
  group: DeleteTagItem[],
  result: DeleteTagsResult
): Promise<boolean> {
  let ok = true;
  for (const item of group) {
    try {
      await deleteTag(projectName, repoShortName, item.digest, item.name);
      result.succeeded.push(item);
    } catch (error) {
      ok = false;
      result.failed.push({
        ...item,
        error: getErrorMessage(error),
      });
    }
  }
  return ok;
}

// 选中 tag 全删后，检查 artifact 是否已无 tag → 若是则 deleteArtifact。
async function maybeDeleteEmptyArtifact(
  projectName: string,
  repoShortName: string,
  digest: string,
  result: DeleteTagsResult
): Promise<void> {
  try {
    const artifact = await getArtifact(projectName, repoShortName, digest);
    // artifact === null：视为已被并发删除/Harbor 自行清理，跳过即可。
    if (artifact && artifact.tags.length === 0) {
      await deleteArtifact(projectName, repoShortName, digest);
      result.untaggedCleaned += 1;
    }
  } catch (error) {
    result.untaggedCleanupErrors.push(`${digest}: ${getErrorMessage(error)}`);
  }
}

// deleteRepo 前的"清场"步骤：扫描历史 untagged artifact 并删除。
async function cleanupHistoricalUntagged(
  projectName: string,
  repoShortName: string,
  result: DeleteTagsResult
): Promise<void> {
  let untagged: string[];
  try {
    untagged = await listUntaggedDigests(projectName, repoShortName);
  } catch (error) {
    result.untaggedCleanupErrors.push(`scan: ${getErrorMessage(error)}`);
    return;
  }

  for (const digest of untagged) {
    try {
      await deleteArtifact(projectName, repoShortName, digest);
      result.untaggedCleaned += 1;
    } catch (error) {
      result.untaggedCleanupErrors.push(`${digest}: ${getErrorMessage(error)}`);
    }
  }
}

export async function listTagsAction(
  projectName: string,
  repoName: string,
  query: Query
) {
  const tags = await listTags(projectName, repoName, query);
  if (tags.length === 0) {
    return [];
  }

  const image = `${process.env.HARBOR_HOST ?? "harbor-sh.haivivi.cn"}/${projectName}/${repoName}`;
  const refCounts = await getPlaybookImageTagRefCounts({
    image,
    tags: tags.map((tag) => tag.name),
  });
  return tags.map((tag) => ({
    ...tag,
    refCount: refCounts[tag.name] ?? 0,
  }));
}

export async function deleteTagsAction(
  projectName: string,
  repoShortName: string,
  items: DeleteTagItem[]
): Promise<DeleteTagsResult> {
  if (!(projectName && repoShortName)) {
    throw new Error("项目名或仓库名不能为空");
  }

  if (!(await isConfiguredProject(projectName))) {
    throw new Error("项目不存在或不在当前仓库配置中");
  }

  if (!(await isWritableProject(projectName))) {
    throw new Error("项目为只读，无法删除 tag");
  }

  const result: DeleteTagsResult = {
    failed: [],
    repoDeleted: false,
    succeeded: [],
    untaggedCleaned: 0,
    untaggedCleanupErrors: [],
  };

  const byDigest = groupItemsByDigest(items);

  for (const [digest, group] of byDigest) {
    const groupAllOk = await deleteSelectedTagsOfArtifact(
      projectName,
      repoShortName,
      group,
      result
    );
    if (groupAllOk) {
      await maybeDeleteEmptyArtifact(
        projectName,
        repoShortName,
        digest,
        result
      );
    }
  }

  if (result.failed.length > 0 || result.succeeded.length === 0) {
    return result;
  }

  if (await hasAnyTag(projectName, repoShortName)) {
    return result;
  }

  await cleanupHistoricalUntagged(projectName, repoShortName, result);

  try {
    await deleteRepo(projectName, repoShortName);
    result.repoDeleted = true;
  } catch (error) {
    result.repoDeleteError = getErrorMessage(error);
  }

  return result;
}

export type ProjectOption = {
  key: string;
  label: string;
  value: string;
};

export async function listProjectOptionsAction(): Promise<ProjectOption[]> {
  const projects = await listProjects();

  return projects.map((project) => ({
    key: project.name,
    label: project.name,
    value: project.name,
  }));
}

export const createPushImageTaskAction = createAction(
  async (data: PushImageInput) => {
    if (!(await isConfiguredProject(data.projectName))) {
      throw new Error("项目不存在或不在当前仓库配置中");
    }

    if (!(await isWritableProject(data.projectName))) {
      throw new Error("项目为只读，无法推送镜像");
    }

    const payload = {
      jobId: "", // 先置空
      type: TaskType.CONTAINER_IMAGE_PUSH,
      parameters: data,
    };
    const result = await createTask(payload);
    return result;
  }
);

export const getPushImageTaskAction = createAction(async (taskId: string) => {
  const result = await getTask(taskId);
  return result;
});
