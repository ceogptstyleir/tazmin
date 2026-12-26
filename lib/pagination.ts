/** صفحه‌بندی یکسان برای فهرست‌ها */
export const DEFAULT_PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 200

export type PageInput = { page?: number; pageSize?: number }
export type PageResult<T> = {
  rows: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export function pageBounds(input: PageInput = {}): { limit: number; offset: number; page: number } {
  const page = Number.isInteger(input.page) && input.page! > 0 ? input.page! : 1
  const limit =
    Number.isInteger(input.pageSize) && input.pageSize! > 0
      ? Math.min(input.pageSize!, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE
  return { limit, offset: (page - 1) * limit, page }
}

export function pageResult<T>(rows: T[], total: number, bounds: { limit: number; page: number }): PageResult<T> {
  return {
    rows,
    total,
    page: bounds.page,
    pageSize: bounds.limit,
    totalPages: Math.max(1, Math.ceil(total / bounds.limit)),
  }
}
