import type { Query } from "../types";

/** Harbor API 原始 project 结构（仅使用到的字段） */
export type HarborProject = {
  name: string;
  project_id: number;
  registry_id?: number | null;
  repo_count: number;
  creation_time: string;
};

/** Harbor API 原始 repo 结构（仅使用到的字段） */
export type HarborRepo = {
  id: number;
  name: string;
  project_id: number;
  update_time: string;
};

/** Harbor API 原始 tag 结构（仅使用到的字段） */
export type HarborTag = {
  name: string;
};

/** Harbor API 原始 artifact 结构（仅使用到的字段） */
export type HarborArtifact = {
  digest: string;
  tags: HarborTag[] | [];
  push_time: string;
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

/** 前端展示用的 repo */
export type Repo = {
  name: string;
  projectName: string;
  tags: string[] | [];
  updatedAt: string;
};

/** 前端展示用的 artifact */
export type Artifact = {
  digest: string;
  tags: string[] | [];
  updatedAt: string;
};

/** 前端展示用的 tag */
export type Tag = {
  digest: string;
  name: string;
  updatedAt: string;
  refCount: number;
};

export type RepoFilter = {
  /** 按标题模糊搜索 */
  name?: string;
};

/**
 * 列表查询参数
 *
 * 分页（Query） + RepoFilter。
 */
export type ListRepoQuery = Query<RepoFilter>;

/** 分页响应结构 */
export type Paged<T> = {
  data: T[];
  total: number;
};
