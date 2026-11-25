import { DeploymentAction, DeploymentStatus, db } from "@repo/db";

/**
 * 统计镜像的每个 tag 被多少个当前部署引用，给「删除镜像 tag」前的提示用。
 *
 * 新链路里镜像写在版本的 values / compose 里，没有固定字段，所以是文本匹配：
 * 当前部署着的版本内容里同时出现了镜像名和这个 tag（作为完整的字符串值或 `镜像:tag`）就算引用。
 * 只会多算不会少算，用于提醒足够。
 */
export async function getImageTagRefCounts(input: {
  image: string;
  tags: string[];
}): Promise<Record<string, number>> {
  const latest = await db.deployment.findMany({
    include: { release: true },
    orderBy: { createdAt: "desc" },
    distinct: ["appId", "environmentId", "profile"],
  });
  const contents = latest
    .filter(
      (deployment) =>
        deployment.action === DeploymentAction.DEPLOY &&
        deployment.status !== DeploymentStatus.FAILED
    )
    .map((deployment) =>
      JSON.stringify([
        deployment.release.values,
        deployment.release.profiles,
        deployment.release.compose,
      ])
    )
    .filter((content) => content.includes(input.image));

  return Object.fromEntries(
    input.tags.map((tag) => [
      tag,
      contents.filter(
        (content) =>
          content.includes(`"${tag}"`) ||
          content.includes(`${input.image}:${tag}`)
      ).length,
    ])
  );
}
