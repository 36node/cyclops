/**
 * 基础查询参数类型
 * @template T - 原始查询类型
 */
export type Query<T extends Record<string, unknown> = Record<string, unknown>> =
  {
    sort?: string; // 排序
    size?: number; // 每页数量
    page?: number; // 页码，0-based
  } & T;
