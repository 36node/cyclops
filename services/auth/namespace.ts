"use server";

import type { ListNamespacesQuery as ApiListNamespacesQuery } from "@36node/auth-sdk";
import { nanoid } from "nanoid";

import { auth } from "./client";
import type {
  CreateNamespaceDto,
  ListNamespaceQuery,
  Namespace,
  UpdateNamespaceDto,
} from "./types";
import { toApiQuery } from "./utils";

function toNamespaceApiQuery(
  query?: ListNamespaceQuery
): ApiListNamespacesQuery | undefined {
  if (!query) {
    return;
  }
  const { key, name, ...rest } = query;
  return {
    ...toApiQuery(rest),
    // 外部使用 key 时，内部用 key_tree 查询（树形查询）
    key_tree: key,
    // 外部使用 name 时，内部用 name_like 查询（模糊查询）
    name_like: name,
  };
}

/**
 * 查询命名空间
 * @param query {ListNamespaceQuery} 查询条件
 * @returns {Promise<Namespace[]>} 命名空间列表
 */
export async function listNamespaces(
  query?: ListNamespaceQuery
): Promise<Namespace[]> {
  // 映射新参数格式到 API 参数
  const apiQuery = toNamespaceApiQuery(query);
  const res = await auth.listNamespaces({ query: apiQuery });
  return res.data;
}

export async function countNamespaces(
  query?: ListNamespaceQuery
): Promise<number> {
  const apiQuery = toNamespaceApiQuery(query);
  const res = await auth.countNamespaces({ query: apiQuery });
  return res.data.count;
}

export async function listAllNamespaces<T extends ListNamespaceQuery>(
  query?: T
): Promise<Namespace[]> {
  const allNamespaces: Namespace[] = [];
  let page = 0;
  const size = 1000; // 每次请求 1000 条

  while (true) {
    const data = await listNamespaces({ ...query, page, size } as T);
    allNamespaces.push(...data);
    if (data.length < size) {
      break;
    }
    page += 1;
  }

  return allNamespaces;
}

/**
 * 获取命名空间
 * @param nsKey {string} 命名空间 id 或 key
 * @returns {Promise<Namespace>} 命名空间信息
 */
export async function getNamespace(nsKey: string): Promise<Namespace> {
  const res = await auth.getNamespace({ path: { key: nsKey } });
  return res.data;
}

/**
 * 更新命名空间
 * @param nsKey {string} 命名空间 id 或 key
 * @param data { name: string } 命名空间信息
 * @returns {Promise<Namespace>}
 */
export async function updateNamespace(
  nsKey: string,
  data: UpdateNamespaceDto
): Promise<Namespace> {
  const res = await auth.updateNamespace({ path: { key: nsKey }, body: data });
  return res.data;
}

/**
 * 创建命名空间
 * @param data { ns?: string; name: string } 命名空间信息
 * @returns {Promise<Namespace>}
 */
export async function createNamespace(
  data: CreateNamespaceDto
): Promise<Namespace> {
  const key = `${data.ns}.${nanoid(8)}`;
  const res = await auth.createNamespace({ body: { ...data, key } });
  return res.data;
}

/**
 * 删除命名空间
 * @param id {string} 命名空间 id
 * @returns {Promise<void>}
 */
export async function deleteNamespace(nsKey: string): Promise<void> {
  await auth.getNamespace({ path: { key: nsKey } });
  await auth.deleteNamespace({ path: { key: nsKey } });
}
