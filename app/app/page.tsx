import Link from 'next/link'
import { getSessionContext, hasPermission, FORBIDDEN_NOTICE_PARAM } from '@/lib/auth-guards'
import { getDashboard } from '@/lib/services/reports'
import { todayISO, formatJalali } from '@/lib/dates'
import { formatRial, formatRialCompact, toPersianDigits } from '@/lib/money'
import { saleKindLabels, type SaleKind } from '@/lib/domain'
import { Badge, Card, EmptyState, Money, PageHeader, SectionTitle, StatCard } from '@/components/ui'
import { FileText, ShoppingCart, Wallet } from 'lucide-react'

export const metadata = { title: 'داشبورد' }

type SearchParams = Promise<{ forbidden?: string }>

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  // بدون عضویت فعال، خودِ چیدمان پیام «بدون مجموعه» را نشان می‌دهد
  const ctx = await getSessionContext()
  if (!ctx) return null
  const sp = await searchParams
  const today = todayISO()

  // ارقام مالی (ماندهٔ صندوق/بانک/طرف‌حساب‌ها و روند ماهانه) فقط برای دارندگان مجوز گزارش
  const canViewReports = hasPermission(ctx, 'reports.view')
  const canViewSales = hasPermission(ctx, 'sales.view')
  const data = canViewReports || canViewSales ? await getDashboard(ctx.orgId) : null
  const maxMonthly = data ? Math.max(1, ...data.monthly.map((m) => m.total)) : 1

  return (
    <div className="space-y-6">
      <PageHeader
        title={`سلام، ${ctx.userName || 'خوش آمدید'}`}
        subtitle={`${ctx.orgName} · امروز ${formatJalali(today)}`}
        action={
          hasPermission(ctx, 'sales.create') ? (
            <Link href="/app/sales/new" className="btn-primary h-10 px-4 text-xs">
              <FileText className="size-4" /> فروش جدید
            </Link>
          ) : null
        }
      />

      {sp[FORBIDDEN_NOTICE_PARAM] ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          به بخش درخواست‌شده دسترسی ندارید. اگر فکر می‌کنید باید دسترسی داشته باشید، از مدیر مجموعه بخواهید نقش شما را
          تغییر دهد.
        </div>
      ) : null}

      {data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {canViewSales ? (
            <StatCard
              label="فروش امروز"
              value={formatRial(data.todaySalesTotal)}
              hint={`${toPersianDigits(data.todaySalesCount)} سند`}
              tone="primary"
              href="/app/sales"
            />
          ) : null}
          {canViewReports ? (
            <>
              <StatCard label="فروش این ماه شمسی" value={formatRial(data.monthSalesTotal)} href="/app/reports" />
              <StatCard
                label="طلب از مشتریان"
                value={formatRial(data.receivableTotal)}
                tone={data.receivableTotal > 0 ? 'danger' : 'default'}
                href="/app/reports?tab=receivables"
              />
              <StatCard
                label="بدهی به فروشندگان"
                value={formatRial(data.payableTotal)}
                tone={data.payableTotal > 0 ? 'warning' : 'default'}
                href="/app/reports?tab=payables"
              />
            </>
          ) : null}
        </div>
      ) : null}

      {data && canViewReports ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="صندوق (نقد)" value={formatRial(data.cashTotal)} tone="success" />
            <StatCard label="موجودی بانک‌ها" value={formatRial(data.bankTotal)} tone="success" />
            <StatCard label="چک‌های نزد صندوق / وصول" value={formatRial(data.chequesInHandTotal)} />
            <StatCard
              label="چک‌های دریافتی سررسیدشده / تا ۷ روز"
              value={formatRial(data.chequesDueSoon.total)}
              hint={`${toPersianDigits(data.chequesDueSoon.count)} فقره`}
              tone={data.chequesDueSoon.count > 0 ? 'warning' : 'default'}
              href="/app/cheques"
            />
          </div>

          <Card className="p-5">
            <SectionTitle>روند فروش ۶ ماه شمسی اخیر</SectionTitle>
            {data.monthly.every((m) => m.total === 0) ? (
              <p className="py-8 text-center text-xs text-[var(--muted-foreground)]">هنوز فروشی ثبت نشده است.</p>
            ) : (
              <div className="flex h-44 items-end justify-around gap-2">
                {data.monthly.map((m) => (
                  <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                    <span className="text-[10px] font-medium text-[var(--muted-foreground)]">
                      {formatRialCompact(m.total)}
                    </span>
                    <div
                      className="w-full max-w-10 rounded-t-lg bg-[var(--primary)]/85"
                      style={{ height: `${Math.max(4, (m.total / maxMonthly) * 100)}%` }}
                      title={formatRial(m.total)}
                    />
                    <span className="text-[10px] text-[var(--muted-foreground)]">{m.month}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}

      <Card className="p-5">
        <SectionTitle>دسترسی سریع</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          {hasPermission(ctx, 'sales.create') && (
            <Link
              href="/app/sales/new"
              className="flex flex-col items-center gap-1.5 rounded-xl bg-[var(--accent)] p-3 text-xs font-bold text-[var(--accent-foreground)]"
            >
              <FileText className="size-5" /> فروش حق‌العمل
            </Link>
          )}
          {hasPermission(ctx, 'purchases.create') && (
            <Link
              href="/app/purchases/new"
              className="flex flex-col items-center gap-1.5 rounded-xl bg-[var(--secondary)] p-3 text-xs font-bold"
            >
              <ShoppingCart className="size-5" /> ثبت خرید
            </Link>
          )}
          {hasPermission(ctx, 'finance.create') && (
            <Link
              href="/app/finance/new"
              className="flex flex-col items-center gap-1.5 rounded-xl bg-[var(--secondary)] p-3 text-xs font-bold"
            >
              <Wallet className="size-5" /> دریافت / پرداخت
            </Link>
          )}
          {hasPermission(ctx, 'parties.manage') && (
            <Link
              href="/app/parties?new=1"
              className="flex flex-col items-center gap-1.5 rounded-xl bg-[var(--secondary)] p-3 text-xs font-bold"
            >
              <span className="text-lg leading-5">＋</span> طرف‌حساب جدید
            </Link>
          )}
        </div>
      </Card>

      {data && canViewSales ? (
        <div>
          <SectionTitle
            extra={
              <Link href="/app/sales" className="text-xs font-bold text-[var(--primary)]">
                همهٔ فروش‌ها
              </Link>
            }
          >
            آخرین اسناد فروش
          </SectionTitle>
          {data.recentSales.length === 0 ? (
            <EmptyState
              title="هنوز سندی ثبت نشده است"
              description="با ثبت اولین فروش، خلاصهٔ حساب مشتری و فروشنده به‌صورت خودکار در دفتر کل ثبت می‌شود."
              action={
                hasPermission(ctx, 'sales.create') ? (
                  <Link href="/app/sales/new" className="btn-primary h-10 px-4 text-xs">
                    ثبت اولین فروش
                  </Link>
                ) : null
              }
            />
          ) : (
            <div className="card divide-y divide-[var(--border)]">
              {data.recentSales.map((s) => (
                <Link
                  key={s.id}
                  href={`/app/sales/${s.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--secondary)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold">{s.customerName}</span>
                      {s.status === 'void' ? <Badge tone="danger">ابطال</Badge> : null}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                      {saleKindLabels[s.kind as SaleKind]} · شماره {toPersianDigits(s.number)} · {formatJalali(s.date)}
                    </div>
                  </div>
                  <Money value={s.status === 'void' ? 0 : s.netTotal} className="shrink-0 text-sm font-bold" />
                </Link>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
