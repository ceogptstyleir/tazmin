import Link from 'next/link'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { listLots } from '@/lib/services/storage'
import { Badge, EmptyState, PageHeader, StatCard } from '@/components/ui'
import { formatJalali } from '@/lib/dates'
import { formatKg, formatRial, toPersianDigits } from '@/lib/money'

export const metadata = { title: 'سردخانه' }

type SearchParams = Promise<{ status?: string }>

export default async function StoragePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('storage.view')
  const sp = await searchParams
  const status = sp.status === 'open' || sp.status === 'closed' ? sp.status : undefined
  const lots = await listLots(ctx.orgId, { status })

  const canManageCosts = hasPermission(ctx, 'costs.manage')
  const openLots = lots.filter((l) => l.status === 'open')
  const remainingWeight = openLots.reduce((s, l) => s + l.remainingWeightG, 0)
  const remainingCost = openLots.reduce((s, l) => s + l.remainingCost, 0)

  return (
    <div className="space-y-4">
      <PageHeader
        title="سردخانه"
        subtitle="بارهای ثبت‌شده، موجودی و بهای تمام‌شده"
        action={
          hasPermission(ctx, 'purchases.create') ? (
            <Link href="/app/purchases/new" className="btn-primary h-10 px-4 text-xs">
              ＋ خرید به سردخانه
            </Link>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="بارهای باز" value={`${toPersianDigits(openLots.length)} بار`} tone="primary" />
        <StatCard label="وزن باقیمانده" value={formatKg(remainingWeight)} />
        {canManageCosts ? (
          <StatCard label="بهای موجودی سردخانه" value={formatRial(remainingCost)} tone="success" />
        ) : null}
        <StatCard label="بارهای بسته‌شده" value={`${toPersianDigits(lots.length - openLots.length)} بار`} />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          { key: '', label: 'همه' },
          { key: 'open', label: 'باز' },
          { key: 'closed', label: 'بسته‌شده' },
        ].map((t) => (
          <Link
            key={t.key}
            href={t.key ? `/app/storage?status=${t.key}` : '/app/storage'}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              (status ?? '') === t.key
                ? 'bg-[var(--primary)] text-white'
                : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {lots.length === 0 ? (
        <EmptyState
          title="باری در سردخانه نیست"
          description="با ثبت «خرید به سردخانه»، بار با وزن، بهای تمام‌شده و میانگین قیمت هر کیلو ساخته می‌شود و می‌توانید آن را تفکیک‌شده بفروشید."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {lots.map((lot) => {
            const soldWeight = lot.inboundWeightG - lot.remainingWeightG
            const progress = lot.inboundWeightG > 0 ? Math.round((soldWeight / lot.inboundWeightG) * 100) : 0
            return (
              <Link
                key={lot.id}
                href={`/app/storage/${lot.id}`}
                className="card block p-4 transition hover:border-[var(--primary)]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold">{lot.title}</span>
                      <Badge tone={lot.status === 'open' ? 'success' : 'neutral'}>
                        {lot.status === 'open' ? 'باز' : 'بسته'}
                      </Badge>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                      {lot.lotNo} · {lot.productName} · {lot.supplierName} · {formatJalali(lot.date)}
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] font-bold text-[var(--primary)]">
                    {toPersianDigits(progress)}٪ فروش
                  </span>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--muted)]">
                  <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${progress}%` }} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <div className="text-[var(--muted-foreground)]">مانده وزن</div>
                    <div className="mt-0.5 font-bold">{formatKg(lot.remainingWeightG)}</div>
                  </div>
                  {canManageCosts ? (
                    <>
                      <div>
                        <div className="text-[var(--muted-foreground)]">میانگین خرید</div>
                        <div className="mt-0.5 font-bold tabular-nums">
                          {formatRial(lot.avgCostPerKg, { unit: false })}
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--muted-foreground)]">بهای باقیمانده</div>
                        <div className="mt-0.5 font-bold tabular-nums">
                          {formatRial(lot.remainingCost, { unit: false })}
                        </div>
                      </div>
                    </>
                  ) : null}
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
