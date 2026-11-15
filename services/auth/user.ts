"use server";

import type {
  ListUsersQuery as ApiListUsersQuery,
  User as UserModel,
} from "@36node/auth-sdk";
import { env } from "@repo/config";

import { auth } from "./client";
import type {
  CreateUserDto,
  ListUserQuery,
  UpdateUserDto,
  User,
} from "./types";
import { toApiQuery } from "./utils";

function toUser(model: UserModel): User {
  return {
    id: model.id,
    username: model.username || "",
    avatar: model.avatar,
    name: model.name || "",
    ns: model.ns || "",
    phone: model.phone,
    roles: model.roles,
    active: model.active,
    expireAt: model.expireAt,
    createdAt: model.createdAt,
    updatedAt: model.updatedAt,
  };
}

function getLocalUser(id: string): User {
  const username = env.LOCAL_USERNAME;
  return {
    id,
    username,
    name: username,
    ns: process.env.KUBE_NAMESPACE ?? "cyclops",
    roles: ["admin"],
    active: true,
  };
}

function toUserApiQuery(query?: ListUserQuery): ApiListUsersQuery | undefined {
  if (!query) {
    return;
  }

  const { ns, name, id, ...rest } = query;

  return {
    ...toApiQuery(rest),
    id,
    ns_tree: ns,
    name_like: name,
  };
}

/**
 * 查询用户
 * @param query 查询条件
 * @returns 用户列表
 */
export async function listUsers(query?: ListUserQuery): Promise<User[]> {
  const res = await auth.listUsers({ query: toUserApiQuery(query) });
  return res.data.map(toUser);
}

export async function listAllUsers(
  query?: Omit<ListUserQuery, "size" | "page">
): Promise<User[]> {
  const allUsers: User[] = [];
  let page = 0;
  const size = 2000;

  while (true) {
    const data = await listUsers({ ...query, page, size });
    allUsers.push(...data);
    if (data.length < size) {
      break;
    }
    page += 1;
  }

  return allUsers;
}

export async function countUsers(query?: Omit<ListUserQuery, "size" | "page">) {
  const res = await auth.countUsers({ query: toUserApiQuery(query) });
  return res.data.count;
}

/**
 * 创建用户
 * @param dto 用户信息
 * @returns 创建成功的用户信息
 */
export async function createUser(dto: CreateUserDto): Promise<User> {
  const res = await auth.createUser({ body: dto });
  return toUser(res.data);
}

/**
 * 获取用户信息（安全版本，不会 redirect）
 * @param id 用户 id
 * @returns 用户信息，获取失败返回 undefined
 */
export async function getUserSafe(id: string): Promise<User | undefined> {
  if (env.CYCLOPS_AUTH_MODE === "local") {
    return getLocalUser(id);
  }

  try {
    const res = await auth.getUser({ path: { userId: id } });
    return toUser(res.data);
  } catch {
    return;
  }
}

/**
 * 获取用户信息
 * @param id 用户 id
 * @param requireActive 是否要求用户必须是启用状态,默认为 true
 * @returns 用户信息
 */
export async function getUser(id: string, requireActive = true): Promise<User> {
  if (env.CYCLOPS_AUTH_MODE === "local") {
    return getLocalUser(id);
  }

  const res = await auth.getUser({ path: { userId: id } });
  const user = toUser(res.data);
  if (requireActive && !user.active) {
    throw new Error("用户已被禁用");
  }
  return user;
}

/**
 * 更新用户信息
 * @param id 用户 id
 * @param dto 更新信息
 * @returns 更新后的用户信息
 */
export async function updateUser(
  id: string,
  dto: UpdateUserDto
): Promise<User> {
  const res = await auth.updateUser({ path: { userId: id }, body: dto });
  return toUser(res.data);
}

/**
 * 更新用户密码
 * @param id 用户 id
 * @param newPassword 新密码
 * @param oldPassword 旧密码（可选，自助修改时传入）
 */
export async function updatePassword(
  id: string,
  newPassword: string,
  oldPassword?: string
): Promise<void> {
  // 自助修改密码：已有单独的操作日志（changePasswordAction），这里避免重复记录
  if (oldPassword !== undefined) {
    await auth.updatePassword({
      path: { userId: id },
      body: { oldPassword, newPassword },
    });
    return;
  }

  await auth.updatePassword({
    path: { userId: id },
    body: { oldPassword, newPassword },
  });
}

/**
 * 按用户名 upsert 用户（幂等）
 * 如果用户名已存在则更新，否则创建新用户
 * @param username 用户名
 * @param dto 用户信息
 * @returns upsert 后的用户信息
 */
export async function upsertUserByUsername(
  username: string,
  dto: CreateUserDto
): Promise<User> {
  const res = await auth.upsertUserByUsername({
    path: { username },
    body: dto,
  });
  return toUser(res.data as UserModel);
}

/**
 * 按手机号 upsert 用户（幂等）
 * 如果手机号已存在则更新，否则创建新用户
 * @param phone 手机号
 * @param dto 用户信息
 * @returns upsert 后的用户信息
 */
export async function upsertUserByPhone(
  phone: string,
  dto: CreateUserDto
): Promise<User> {
  const res = await auth.upsertUserByPhone({
    path: { phone },
    body: dto,
  });
  return toUser(res.data as UserModel);
}

/**
 * 删除用户
 * @param id 用户 id
 */
export async function deleteUser(id: string): Promise<void> {
  await auth.deleteUser({ path: { userId: id } });
}
