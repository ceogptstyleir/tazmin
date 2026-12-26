import Link from 'next/link'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { listPurchases } from '@/lib/services/purchases'
import { Badge, EmptyState, Money, PageHeader } from '@/components/ui'
import { formatJalali } from '@/lib/dates'
import { toPersianDigits } from '@/lib/money'
import { purchaseKindLabels, purchaseKinds, type PurchaseKind } from '@/lib/domain'

export const metadata = { title: 'خریدها' }

type SearchParams = Promise<{ kind?: string; from?: string; to?: string }>

export default async function PurchasesPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('purchases.view')
  const sp = await searchParams
  const kind = purchaseKinds.includes(sp.kind as PurchaseKind) ? (sp.kind as PurchaseKind) : undefined
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from : undefined
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to : undefined

  const rows = await listPurchases(ctx.orgId, { kind, from, to, limit: 150 })
  const total = rows.filter((r) => r.status === 'posted').reduce((s, r) => s + r.total, 0)

  return (
    <div className="space-y-4">
      <PageHeader
        title="خریدها"
        subtitle={`${toPersianDigits(rows.length)} سند · جمع ${toPersianDigits(total.toLocaleString('en-US'))} ریال`}
        action={
          hasPermission(ctx, 'purchases.create') ? (
            <Link href="/app/purchases/new" className="btn-primary h-10 px-4 text-xs">
              ＋ خرید جدید
            </Link>
          ) : null
        }
      />

      <div className="card p-3">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="field-label">نوع خرید</span>
            <select name="kind" defaultValue={kind ?? ''} className="field-input h-10 w-48">
              <option value="">همه</option>
              {purchaseKinds.map((k) => (
                <option key={k} value={k}>
                  {purchaseKindLabels[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="field-label">از تاریخ</span>
            <input type="date" name="from" defaultValue={from} className="field-input h-10" dir="ltr" />
          </label>
          <label className="block">
            <span className="field-label">تا تاریخ</span>
            <input type="date" name="to" defaultValue={to} className="field-input h-10" dir="ltr" />
          </label>
          <button type="submit" className="btn-secondary h-10 px-4 text-xs">
            فیلتر
          </button>
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="سند خریدی پیدا نشد"
          description="خرید از فروشندگان / بارفرست‌ها را اینجا ثبت کنید. خرید سردخانه به‌صورت خودکار یک «بار» می‌سازد."
          action={
            hasPermission(ctx, 'purchases.create') ? (
              <Link href="/app/purchases/new" className="btn-primary h-10 px-4 text-xs">
                ثبت خرید
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {rows.map((p) => (
            <Link key={p.id} href={`/app/purchases/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--secondary)]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold">{p.supplierName}</span>
                  <Badge tone={p.kind === 'storage' ? 'primary' : 'neutral'}>{purchaseKindLabels[p.kind]}</Badge>
                  {p.status === 'void' ? <Badge tone="danger">ابطال</Badge> : null}
                </div>
                <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                  شماره {toPersianDigits(p.number)} · {formatJalali(p.date)}
                </div>
              </div>
              <Money value={p.total} className={`shrink-0 text-sm font-bold ${p.status === 'void' ? 'line-through opacity-60' : ''}`} />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
