import type { Project, Repo, Tag } from "./types";

export const projects: Project[] = [
  {
    name: "cyclops",
    type: "Project",
    repoCount: 6,
    createdAt: "2025-08-12T09:30:00.000Z",
  },
  {
    name: "sample-app",
    type: "Project",
    repoCount: 3,
    createdAt: "2025-10-21T02:15:00.000Z",
  },
  {
    name: "legacy-app",
    type: "Project",
    repoCount: 2,
    createdAt: "2024-12-03T11:45:00.000Z",
  },
  {
    name: "dockerhub-cache",
    type: "Proxy cache",
    repoCount: 28,
    createdAt: "2024-11-18T08:00:00.000Z",
  },
  {
    name: "ghcr-cache",
    type: "Proxy cache",
    repoCount: 12,
    createdAt: "2025-02-27T14:20:00.000Z",
  },
];

export const reposByProject: Record<string, Repo[]> = {
  cyclops: [
    {
      name: "cyclops/admin",
      tags: ["1.32.0", "1.31.2", "1.31.1", "1.31.0", "1.30.4", "1.30.3"],
      updatedAt: "2026-07-03T10:12:00.000Z",
    },
    {
      name: "cyclops/runner",
      tags: ["0.9.1", "0.9.0", "0.8.7"],
      updatedAt: "2026-07-01T06:40:00.000Z",
    },
    {
      name: "cyclops/db",
      tags: ["16.4", "16.3"],
      updatedAt: "2026-05-19T03:25:00.000Z",
    },
    {
      name: "cyclops/mqtt-producer",
      tags: ["0.4.2", "0.4.1", "0.4.0"],
      updatedAt: "2026-06-11T12:05:00.000Z",
    },
    {
      name: "cyclops/mqtt-subscriber",
      tags: ["0.4.2", "0.4.1"],
      updatedAt: "2026-06-11T12:06:00.000Z",
    },
    {
      name: "cyclops/aio",
      tags: ["1.6.0"],
      updatedAt: "2026-04-02T09:00:00.000Z",
    },
  ],
  "sample-app": [
    {
      name: "sample-app/web",
      tags: ["1.4.2", "1.4.1", "1.4.0", "1.3.9"],
      updatedAt: "2026-07-04T15:30:00.000Z",
    },
    {
      name: "sample-app/worker",
      tags: ["1.4.2", "1.4.1"],
      updatedAt: "2026-07-04T15:31:00.000Z",
    },
    {
      name: "sample-app/migrate",
      tags: ["1.4.0"],
      updatedAt: "2026-06-28T08:22:00.000Z",
    },
  ],
  "legacy-app": [
    {
      name: "legacy-app/api",
      tags: ["2.11.0", "2.10.3"],
      updatedAt: "2026-03-15T04:10:00.000Z",
    },
    {
      name: "legacy-app/gateway",
      tags: ["2.9.0"],
      updatedAt: "2025-12-20T10:55:00.000Z",
    },
  ],
  "dockerhub-cache": [
    {
      name: "dockerhub-cache/library/redis",
      tags: ["7.4", "7.2", "6.2"],
      updatedAt: "2026-06-30T01:00:00.000Z",
    },
    {
      name: "dockerhub-cache/library/postgres",
      tags: ["16.4", "15.8"],
      updatedAt: "2026-06-25T01:00:00.000Z",
    },
    {
      name: "dockerhub-cache/library/nginx",
      tags: ["1.27", "1.26", "1.25"],
      updatedAt: "2026-06-18T01:00:00.000Z",
    },
  ],
  "ghcr-cache": [
    {
      name: "ghcr-cache/actions/runner",
      tags: ["2.320.0", "2.319.1"],
      updatedAt: "2026-06-22T01:00:00.000Z",
    },
  ],
};

export function getRepos(projectName: string): Repo[] {
  return reposByProject[projectName] ?? [];
}

/** 由字符串生成确定性的伪 sha256 十六进制串（保证 SSR/客户端一致） */
function pseudoHex(seed: string, length: number): string {
  const hexChars = "0123456789abcdef";
  const modulus = 2_147_483_647;
  let hash = 2_166_136_261 % modulus;
  // 先吸收完整 seed，保证不同 seed 的输出从首位开始就不同
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % modulus;
  }
  let result = "";
  for (let index = 0; index < length; index += 1) {
    hash = (hash * 31 + index + 7) % modulus;
    result += hexChars[hash % 16];
  }
  return result;
}

const DAY_MS = 86_400_000;

/** 为镜像仓库生成历史版本（tag）模拟数据 */
export function buildRepoTags(repo: Repo): Tag[] {
  const baseTime = new Date(repo.updatedAt).getTime();
  return repo.tags.map((name, index) => ({
    name,
    digest: `sha256:${pseudoHex(`${repo.name}:${name}`, 64)}`,
    updatedAt: new Date(baseTime - index * 11 * DAY_MS).toISOString(),
    refCount: index === 0 ? 1 : 0,
  }));
}
