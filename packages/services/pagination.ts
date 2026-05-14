import type { PaginationQuery } from "./types";

type NormalizePaginationOptions = {
  defaultLimit?: number;
};

export type NormalizedPagination = {
  offset: number;
  limit: number;
  page: number;
  size: number;
};

function toNonNegativeInteger(
  value: number | undefined,
  fallback: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(0, Math.trunc(value));
}

function toPositiveInteger(
  value: number | undefined,
  fallback: number
): number {
  const normalized = toNonNegativeInteger(value, fallback);
  return normalized > 0 ? normalized : fallback;
}

export function normalizePagination(
  query: Pick<PaginationQuery, "limit" | "offset" | "page" | "size">,
  options: NormalizePaginationOptions = {}
): NormalizedPagination {
  const defaultLimit = toPositiveInteger(options.defaultLimit, 10);
  const requestedLimit = query.limit ?? query.size;
  const limit =
    requestedLimit === 0 ? 0 : toPositiveInteger(requestedLimit, defaultLimit);
  const page = toNonNegativeInteger(query.page, 0);
  const offset =
    query.offset === undefined
      ? page * limit
      : toNonNegativeInteger(query.offset, 0);

  return {
    offset,
    limit,
    page: limit > 0 ? Math.floor(offset / limit) : 0,
    size: limit,
  };
}
