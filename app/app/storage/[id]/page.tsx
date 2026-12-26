import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { getLotDetail } from '@/lib/services/storage'
import { Badge, Card, PageHeader, StatCard } from '@/components/ui'
import { formatJalali } from '@/lib/dates'
import { formatKg, formatRial, toPersianDigits } from '@/lib/money'

export const metadata = { title: 'بار سردخانه' }

type Params = Promise<{ id: string }>

export default async function LotPage({ params }: { params: Params }) {
  const ctx = await requirePagePermission('storage.view')
  const { id } = await params
  const detail = await getLotDetail(ctx.orgId, id)
  if (!detail) notFound()

  const { lot, sales } = detail
  // ارقام بهای تمام‌شده و سود فقط برای دارندگان مجوز نمایش داده می‌شود
  const canManageCosts = hasPermission(ctx, 'costs.manage')
  const soldWeight = lot.inboundWeightG - lot.remainingWeightG
  const soldAmount = sales.reduce((s, x) => s + x.amount, 0)
  const avgSalePrice = soldWeight > 0 ? Math.round((soldAmount * 1000) / soldWeight) : 0
  const realizedProfit = soldAmount - (lot.costTotal - lot.remainingCost)

  return (
    <div className="space-y-5">
      <PageHeader
        title={lot.title}
        subtitle={`${lot.lotNo} · ${lot.productName} · ${detail.supplierName} · ${formatJalali(lot.date)}`}
        back={{ href: '/app/storage', label: 'سردخانه' }}
        action={
          lot.status === 'open' && hasPermission(ctx, 'sales.create') ? (
            <Link href="/app/sales/new?kind=storage" className="btn-primary h-10 px-4 text-xs">
              ＋ فروش از این بار
            </Link>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="وزن اولیه" value={formatKg(lot.inboundWeightG)} />
        <StatCard label="وزن باقیمانده" value={formatKg(lot.remainingWeightG)} tone="primary" />
        {canManageCosts ? <StatCard label="میانگین خرید هر کیلو" value={formatRial(lot.avgCostPerKg)} /> : null}
        <StatCard label="میانگین فروش هر کیلو" value={soldWeight > 0 ? formatRial(avgSalePrice) : '—'} tone="success" />
        {canManageCosts ? (
          <StatCard
            label="سود محقق‌شده"
            value={formatRial(realizedProfit)}
            tone={realizedProfit >= 0 ? 'success' : 'danger'}
          />
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {canManageCosts ? (
          <Card className="space-y-2 p-4 text-sm">
            <div className="text-sm font-bold">بهای تمام‌شده</div>
            <Row label="جمع بهای بار + کرایه" value={formatRial(lot.costTotal)} />
            <Row label="بهای باقیماندهٔ موجودی" value={formatRial(lot.remainingCost)} />
            <Row label="بهای فروش‌رفته" value={formatRial(lot.costTotal - lot.remainingCost)} />
            <div className="flex justify-between border-t border-[var(--border)] pt-2 font-bold">
              <span>سود محقق‌شده تا این لحظه</span>
              <span className={realizedProfit >= 0 ? 'text-[var(--success)]' : 'text-[var(--destructive)]'}>
                {formatRial(realizedProfit)}
              </span>
            </div>
          </Card>
        ) : null}
        <Card className="space-y-2 p-4 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">وضعیت بار</span>
            <Badge tone={lot.status === 'open' ? 'success' : 'neutral'}>
              {lot.status === 'open' ? 'باز' : 'بسته‌شده'}
            </Badge>
          </div>
          <Row label="وزن فروش‌رفته" value={formatKg(soldWeight)} />
          <Row label="جمع فروش" value={formatRial(soldAmount)} />
          <Row label="تعداد اسناد فروش" value={toPersianDigits(sales.length)} />
          {canManageCosts && lot.expensesTotal > 0 ? (
            <Row label="کرایه و مخارج سرمایه‌شده" value={formatRial(lot.expensesTotal)} />
          ) : null}
        </Card>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-bold">فروش‌های این بار</h2>
        {sales.length === 0 ? (
          <Card className="p-6 text-center text-xs text-[var(--muted-foreground)]">
            هنوز از این بار فروشی ثبت نشده است.
          </Card>
        ) : (
          <div className="table-wrap">
            <table className="table-base">
              <thead>
                <tr>
                  <th>شماره سند</th>
                  <th>تاریخ</th>
                  <th>مشتری</th>
                  <th>وزن فروش</th>
                  <th>مبلغ فروش</th>
                  <th>میانگین هر کیلو</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/app/sales/${s.id}`} className="text-xs font-bold text-[var(--primary)]">
                        #{toPersianDigits(s.number)}
                      </Link>
                    </td>
                    <td className="text-xs">{formatJalali(s.date)}</td>
                    <td className="text-xs">{s.customerName}</td>
                    <td className="text-xs tabular-nums">{formatKg(s.weightG)}</td>
                    <td className="text-xs font-bold tabular-nums">{formatRial(s.amount, { unit: false })}</td>
                    <td className="text-xs tabular-nums">{formatRial(s.avgSalePricePerKg, { unit: false })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 text-xs">
      <span className="text-[var(--muted-foreground)]">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}
