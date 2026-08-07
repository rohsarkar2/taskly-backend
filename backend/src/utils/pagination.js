import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "../config/constant.js";

/**
 * Normalises `?page` / `?limit` query params into safe integers.
 */
export const getPagination = (query = {}) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const requested = parseInt(query.limit, 10) || DEFAULT_PAGE_SIZE;
  const limit = Math.min(Math.max(requested, 1), MAX_PAGE_SIZE);
  return { page, limit, skip: (page - 1) * limit };
};

export const buildPaginationMeta = (total, page, limit) => ({
  total,
  currentPage: page,
  limit,
  totalPages: Math.ceil(total / limit) || 0,
  hasNextPage: page * limit < total,
  hasPrevPage: page > 1,
});

/**
 * Turns `?sortBy=dueDate&sortOrder=asc` into a mongoose sort object, refusing
 * any field that is not explicitly allowed.
 */
export const buildSort = (query = {}, allowedFields = [], fallback = { createdAt: -1 }) => {
  const { sortBy, sortOrder } = query;
  if (!sortBy || !allowedFields.includes(sortBy)) return fallback;
  return { [sortBy]: sortOrder === "asc" ? 1 : -1 };
};
