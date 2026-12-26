import Link from 'next/link'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { listSales } from '@/lib/services/sales'
import { Badge, EmptyState, Money, PageHeader } from '@/components/ui'
import { Pagination } from '@/components/pagination'
import { formatJalali } from '@/lib/dates'
import { formatRial, toPersianDigits } from '@/lib/money'
import { saleKindLabels, saleKinds, type SaleKind } from '@/lib/domain'
import { pageParamSchema } from '@/lib/validation/schemas'

export const metadata = { title: 'فروش‌ها' }

type SearchParams = Promise<{ kind?: string; from?: string; to?: string; page?: string }>

export default async function SalesPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('sales.view')
  const sp = await searchParams
  const kind = saleKinds.includes(sp.kind as SaleKind) ? (sp.kind as SaleKind) : undefined
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from : undefined
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to : undefined
  const page = pageParamSchema.parse(sp.page)

  const result = await listSales(ctx.orgId, { kind, from, to, page })
  const { rows } = result

  return (
    <div className="space-y-4">
      <PageHeader
        title="فروش‌ها"
        subtitle={`${toPersianDigits(result.total)} سند · جمع اسناد معتبر ${formatRial(result.postedTotal, { unit: false })} ریال`}
        action={
          hasPermission(ctx, 'sales.create') ? (
            <Link href="/app/sales/new" className="btn-primary h-10 px-4 text-xs">
              ＋ فروش جدید
            </Link>
          ) : null
        }
      />

      <div className="card p-3">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="field-label">نوع فروش</span>
            <select name="kind" defaultValue={kind ?? ''} className="field-input h-10 w-44">
              <option value="">همه</option>
              {saleKinds.map((k) => (
                <option key={k} value={k}>
                  {saleKindLabels[k]}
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
          title="سند فروشی پیدا نشد"
          description="با ثبت اولین فروش، صافی و سند دفتر کل به‌صورت خودکار ساخته می‌شود."
          action={
            hasPermission(ctx, 'sales.create') ? (
              <Link href="/app/sales/new" className="btn-primary h-10 px-4 text-xs">
                ثبت فروش
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {rows.map((s) => (
            <Link
              key={s.id}
              href={`/app/sales/${s.id}`}
              className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--secondary)]"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold">{s.customerName}</span>
                  <Badge tone={s.kind === 'commission' ? 'primary' : 'neutral'}>{saleKindLabels[s.kind]}</Badge>
                  {s.saleType === 'cash' ? <Badge tone="success">نقد</Badge> : null}
                  {s.status === 'void' ? <Badge tone="danger">ابطال</Badge> : null}
                </div>
                <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                  شماره {toPersianDigits(s.number)} · {formatJalali(s.date)}
                  {s.supplierName ? ` · فروشنده: ${s.supplierName}` : ''}
                </div>
              </div>
              <div className="shrink-0 text-left">
                <Money
                  value={s.netTotal}
                  className={`text-sm font-bold ${s.status === 'void' ? 'line-through opacity-60' : ''}`}
                />
              </div>
            </Link>
          ))}
        </div>
      )}

      {result.totalPages > 1 ? <Pagination result={result} basePath="/app/sales" params={{ kind, from, to }} /> : null}
    </div>
  )
}
