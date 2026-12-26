import Link from 'next/link'

/** جابه‌جایی بین نسخه‌های فاکتور (مثلاً نسخهٔ مشتری / نسخهٔ فروشنده) با پارامتر آدرس */
export function CopySwitcher({
  basePath,
  current,
  options,
}: {
  basePath: string
  current: string
  options: { value: string; label: string }[]
}) {
  return (
    <div className="no-print inline-flex rounded-xl border border-[var(--border)] bg-white p-1 shadow-[0_1px_2px_rgba(16,24,20,0.04)]">
      {options.map((o) => {
        const active = o.value === current
        return (
          <Link
            key={o.value}
            href={`${basePath}?copy=${o.value}`}
            scroll={false}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              active
                ? 'bg-[var(--primary)] text-white'
                : 'text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]'
            }`}
          >
            {o.label}
          </Link>
        )
      })}
    </div>
  )
}
