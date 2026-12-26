import Link from 'next/link'

export default function NotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="text-4xl">🧾</div>
      <h1 className="text-lg font-extrabold">صفحه یا سند پیدا نشد</h1>
      <p className="max-w-sm text-xs leading-6 text-[var(--muted-foreground)]">
        ممکن است سند حذف شده باشد، لینک اشتراک باطل شده باشد یا آدرس اشتباه باشد.
      </p>
      <Link href="/app" className="btn-primary mt-2 h-10 px-4 text-xs">
        بازگشت به داشبورد
      </Link>
    </div>
  )
}
