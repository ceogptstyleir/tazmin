import Link from 'next/link'
import { toPersianDigits } from '@/lib/money'
import type { PageResult } from '@/lib/pagination'

/** ناوبری صفحه‌بندی فهرست‌ها؛ پارامترهای فعلی فیلتر حفظ می‌شوند */
export function Pagination({
  result,
  basePath,
  params,
}: {
  result: PageResult<unknown>
  basePath: string
  params: Record<string, string | undefined>
}) {
  const build = (page: number) => {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) if (value) search.set(key, value)
    if (page > 1) search.set('page', String(page))
    const query = search.toString()
    return query ? `${basePath}?${query}` : basePath
  }

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--muted-foreground)]">
      <span>
        {toPersianDigits(result.total)} مورد · صفحهٔ {toPersianDigits(result.page)} از{' '}
        {toPersianDigits(result.totalPages)}
      </span>
      <div className="flex gap-2">
        {result.page > 1 ? (
          <Link href={build(result.page - 1)} className="btn-secondary h-9 px-3">
            قبلی
          </Link>
        ) : null}
        {result.page < result.totalPages ? (
          <Link href={build(result.page + 1)} className="btn-secondary h-9 px-3">
            بعدی
          </Link>
        ) : null}
      </div>
    </div>
  )
}
