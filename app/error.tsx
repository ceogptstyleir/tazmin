'use client'

import Link from 'next/link'
import { useEffect } from 'react'

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[tazmin] page error:', error)
  }, [error])

  const forbidden = error.message?.includes('دسترسی')

  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="text-4xl">{forbidden ? '🔒' : '⚠️'}</div>
      <h1 className="text-lg font-extrabold">{forbidden ? 'دسترسی مجاز نیست' : 'مشکلی پیش آمد'}</h1>
      <p className="max-w-sm text-xs leading-6 text-[var(--muted-foreground)]">
        {forbidden
          ? 'نقش شما اجازهٔ دیدن این بخش را ندارد. اگر فکر می‌کنید اشتباه است، از مالک مجموعه بخواهید دسترسی لازم را بدهد.'
          : 'خطای غیرمنتظره‌ای رخ داد. دوباره تلاش کنید؛ اگر ادامه داشت با پشتیبانی تماس بگیرید.'}
      </p>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={reset} className="btn-primary h-10 px-4 text-xs">
          تلاش دوباره
        </button>
        <Link href="/app" className="btn-secondary h-10 px-4 text-xs">
          داشبورد
        </Link>
      </div>
    </div>
  )
}
