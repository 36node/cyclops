/** Harbor API 原始 project 结构（仅使用到的字段） */
export type HarborProject = {
  name: string;
  project_id: number;
  registry_id?: number | null;
  repo_count: number;
  creation_time: string;
};

/** project 类型：普通项目 or 镜像代理 */
export type ProjectType = "PROJECT" | "PROXY_CACHE";

/** 前端展示用的 project */
export type Project = {
  name: string;
  projectId: number;
  type: ProjectType;
  repoCount: number;
  createdAt: string;
};
