import {
  type Profile,
  type ReleaseInput,
  releaseInputSchema,
} from "@repo/agent-protocol";
import { db, type Prisma, type Release } from "@repo/db";

import { fromDeployType, toDeployType } from "./environment";
import { ReleaseInvalidError, ReleaseNotFoundError } from "./errors";
import type { ReleaseSummary } from "./types";

export function releaseProfiles(release: Release): Record<string, Profile> {
  return (release.profiles ?? {}) as Record<string, Profile>;
}

function toSummary(release: Release): ReleaseSummary {
  return {
    id: release.id,
    appId: release.appId,
    name: release.name,
    version: release.version,
    type: fromDeployType(release.type),
    profiles: Object.keys(releaseProfiles(release)).sort(),
    createdAt: release.createdAt.toISOString(),
  };
}

/** 登记应用的一个版本。同一 (appId, version) 重复发布会覆盖，方便 CI 重跑。 */
export async function createRelease(input: unknown): Promise<ReleaseSummary> {
  const parsed = releaseInputSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ReleaseInvalidError(
      `版本内容不合法: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`.trim()
    );
  }
  const data: ReleaseInput = parsed.data;
  // 界面上（或 CI 按名称）创建的应用，版本只能由 cyclops 自己写：
  // 否则拿着 .cyclops/ token 的人能改掉它的 release、namespace，绕出命名空间的限制
  if ((await db.app.count({ where: { key: data.manifest.id } })) > 0) {
    throw new ReleaseInvalidError(
      `${data.manifest.id} 是在 cyclops 里创建的应用，不能用 .cyclops/ 发布版本`
    );
  }

  const fields = {
    type: toDeployType(data.manifest.type),
    name: data.manifest.name,
    manifest: data.manifest as Prisma.InputJsonValue,
    chartRef: data.chart?.ref ?? null,
    chartVersion: data.chart?.version ?? null,
    values: data.values as Prisma.InputJsonValue,
    profiles: data.profiles as Prisma.InputJsonValue,
  };

  const release = await db.release.upsert({
    where: {
      appId_version: { appId: data.manifest.id, version: data.version },
    },
    create: { appId: data.manifest.id, version: data.version, ...fields },
    update: fields,
  });

  return toSummary(release);
}

export async function listReleases(appId?: string): Promise<ReleaseSummary[]> {
  const releases = await db.release.findMany({
    where: appId ? { appId } : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return releases.map(toSummary);
}

/** 取指定版本；不指定时取该应用最新发布的版本 */
export async function getReleaseOrThrow(
  appId: string,
  version?: string
): Promise<Release> {
  const release = version
    ? await db.release.findUnique({
        where: { appId_version: { appId, version } },
      })
    : await db.release.findFirst({
        where: { appId },
        orderBy: { createdAt: "desc" },
      });
  if (!release) {
    throw new ReleaseNotFoundError(
      version
        ? `应用 ${appId} 没有版本 ${version}`
        : `应用 ${appId} 还没有发布过版本`
    );
  }
  return release;
}
