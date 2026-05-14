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

/**
 * 基础分页查询参数类型
 *
 * 兼容两套分页模型：
 * - `page/size`：现有 service 默认使用的 0-based 页码模型
 * - `offset/limit`：更贴近数据库 `skip/take` 的偏移量模型
 *
 * 归一化时约定 `offset/limit` 优先，未传时回退到 `page/size`。
 */
export type PaginationQuery = {
  sort?: string; // 排序
  size?: number; // 每页数量（兼容字段）
  page?: number; // 页码，0-based（兼容字段）
  limit?: number; // 每页数量（推荐字段）
  offset?: number; // 偏移量（推荐字段）
};
