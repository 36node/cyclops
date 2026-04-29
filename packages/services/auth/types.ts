/**
 * 基础查询参数类型
 * @template T - 原始查询类型，可以包含 sort 字段
 */
export type Query<T extends Record<string, unknown> = Record<string, unknown>> =
  {
    size?: number;
    page?: number;
  } & T;

/**
 * 基础 API 查询参数类型
 * @template T - 原始查询类型
 */
export type ApiQuery<
  T extends Record<string, unknown> = Record<string, unknown>,
> = {
  _limit?: number;
  _offset?: number;
} & (T extends { sort: infer S } ? Omit<T, "sort"> & { _sort?: S } : T);

/* -------------------------------------------------------------------------------------------------
 * user
 * -----------------------------------------------------------------------------------------------*/

export type User = {
  id: string;
  username: string;
  avatar?: string;
  name: string;
  ns: string;
  phone?: string | null;
  roles: string[];
  active?: boolean;
  expireAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
};

export type UserSort =
  | "createdAt"
  | "-createdAt"
  | "updatedAt"
  | "-updatedAt"
  | "lastLoginAt"
  | "-lastLoginAt"
  | "expireAt"
  | "-expireAt";

export type UserFilter = {
  sort?: UserSort;
  id?: string[]; // 按 ID 数组查询
  ns?: string; // 树形查询：获取该节点及其所有子节点
  name?: string; // 名称模糊查询
};

export type ListUserQuery = Query<UserFilter>;

export type CreateUserDto = {
  ns: string;
  name: string;
  username?: string;
  phone?: string | null;
  roles?: string[];
  active?: boolean;
};

export type UpdateUserDto = Partial<CreateUserDto>;

/* -------------------------------------------------------------------------------------------------
 * namespace
 * -----------------------------------------------------------------------------------------------*/

export type Namespace = {
  key: string; // 命名空间唯一标识
  name: string; // 命名空间名称
  ns?: string; // 父命名空间 key
  desc?: string; // 描述
  seq?: number; // 排序
  parent?: Namespace; // 父命名空间
};

export type NamespaceSort =
  | "createdAt"
  | "-createdAt"
  | "updatedAt"
  | "-updatedAt"
  | "key"
  | "-key"
  | "name"
  | "-name";

type NamespaceFilter = {
  sort?: NamespaceSort;
  key?: string;
  ns?: string; // 树形查询：获取该节点及其所有子节点
  name?: string; // 名称模糊查询
};

export type ListNamespaceQuery = Query<NamespaceFilter>;

export type CreateNamespaceDto = {
  ns?: string; // 父命名空间 key
  name: string;
  desc?: string;
  seq: number;
};

export type UpdateNamespaceDto = {
  name?: string;
  desc?: string;
  seq?: number;
};

/* -------------------------------------------------------------------------------------------------
 * captcha
 * -----------------------------------------------------------------------------------------------*/

export type Captcha = {
  key: string;
  image: string;
  expireAt: Date;
};

export type VerifyCaptchaDto = {
  key: string;
  code: string;
};
