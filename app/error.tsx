'use client'

import Link from 'next/link'
import { useEffect } from 'react'

/**
 * مرز خطای سراسری. متن خطا عمداً نشان داده نمی‌شود: در تولید Next.js پیام خطای سرور را
 * حذف می‌کند و در توسعه هم ممکن است حاوی جزئیات داخلی باشد. برای پیگیری، digest را یادداشت کنید.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[tazmin] page error:', error)
  }, [error])

  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="text-4xl">⚠️</div>
      <h1 className="text-lg font-extrabold">مشکلی پیش آمد</h1>
      <p className="max-w-sm text-xs leading-6 text-[var(--muted-foreground)]">
        این صفحه نمایش داده نشد. دوباره تلاش کنید؛ اگر ادامه داشت، نشست‌ها و نقش خود را در «تنظیمات ← امنیت حساب» بررسی
        کنید یا با پشتیبانی تماس بگیرید.
      </p>
      {error.digest ? (
        <p className="text-[11px] text-[var(--muted-foreground)]" dir="ltr">
          کد پیگیری: {error.digest}
        </p>
      ) : null}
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
