import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth-guards'
import {
  getBalanceSheet,
  getCashReport,
  getChequeSummary,
  getDailyReport,
  getIncomeStatement,
  getPartyBalances,
  getTrialBalance,
} from '@/lib/services/reports'
import { Card, EmptyState, PageHeader, StatCard } from '@/components/ui'
import {
  currentJalaliMonthRange,
  currentJalaliYearRange,
  formatJalali,
  isValidISODate,
  lastJalaliMonthsRange,
  todayISO,
} from '@/lib/dates'
import { formatRial, toPersianDigits } from '@/lib/money'
import { chequeDirectionLabels, chequeStatusLabels, type ChequeStatus } from '@/lib/domain'

export const metadata = { title: 'گزارش‌ها' }

type SearchParams = Promise<{ tab?: string; from?: string; to?: string; date?: string }>

/** بازه‌های آماده بر اساس تقویم شمسی (به وقت تهران) */
const rangePresets = [
  { key: 'month', label: 'این ماه', range: () => currentJalaliMonthRange() },
  { key: '6m', label: '۶ ماه اخیر', range: () => lastJalaliMonthsRange(6) },
  { key: 'year', label: 'امسال', range: () => currentJalaliYearRange() },
]

/** بازهٔ معتبر از کوئری؛ در غیر این صورت ماه شمسی جاری. سقف بازه همیشه «امروز» است. */
function pickRange(from?: string, to?: string): { from: string; to: string } {
  const today = todayISO()
  const fallback = currentJalaliMonthRange()
  if (!from || !to || !isValidISODate(from) || !isValidISODate(to) || from > to) return fallback
  return { from, to: to > today ? today : to }
}

const tabs = [
  { key: 'income', label: 'سود و زیان' },
  { key: 'balance', label: 'ترازنامه' },
  { key: 'trial', label: 'تراز آزمایشی' },
  { key: 'daily', label: 'گزارش روزانه' },
  { key: 'cash', label: 'گردش صندوق و بانک' },
  { key: 'receivables', label: 'بدهکاران' },
  { key: 'payables', label: 'بستانکاران' },
  { key: 'partners', label: 'شرکا' },
  { key: 'cheques', label: 'خلاصهٔ چک‌ها' },
] as const

type TabKey = (typeof tabs)[number]['key']

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('reports.view')
  const sp = await searchParams
  const tab: TabKey = tabs.some((t) => t.key === sp.tab) ? (sp.tab as TabKey) : 'income'
  const today = todayISO()
  const { from, to } = pickRange(sp.from, sp.to)
  const day = sp.date && isValidISODate(sp.date) && sp.date <= today ? sp.date : today
  const activePreset = rangePresets.find((p) => {
    const r = p.range()
    return r.from === from && r.to === to
  })?.key

  const rangeForm =
    tab === 'income' || tab === 'cash' ? (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[var(--muted-foreground)]">بازهٔ شمسی:</span>
          {rangePresets.map((preset) => (
            <Link
              key={preset.key}
              href={`/app/reports?tab=${tab}&from=${preset.range().from}&to=${preset.range().to}`}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                activePreset === preset.key
                  ? 'bg-[var(--secondary)] text-[var(--foreground)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]'
              }`}
            >
              {preset.label}
            </Link>
          ))}
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="tab" value={tab} />
          <label className="block">
            <span className="field-label">از تاریخ</span>
            <input type="date" name="from" defaultValue={from} className="field-input h-10" dir="ltr" />
          </label>
          <label className="block">
            <span className="field-label">تا تاریخ</span>
            <input type="date" name="to" defaultValue={to} className="field-input h-10" dir="ltr" />
          </label>
          <button type="submit" className="btn-secondary h-10 px-4 text-xs">
            نمایش
          </button>
          <span className="text-[11px] text-[var(--muted-foreground)]">
            {formatJalali(from)} تا {formatJalali(to)}
          </span>
        </form>
      </div>
    ) : null

  const dayForm =
    tab === 'daily' ? (
      <form method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="daily" />
        <label className="block">
          <span className="field-label">روز</span>
          <input type="date" name="date" defaultValue={day} max={today} className="field-input h-10" dir="ltr" />
        </label>
        <button type="submit" className="btn-secondary h-10 px-4 text-xs">
          نمایش
        </button>
        <span className="text-[11px] text-[var(--muted-foreground)]">{formatJalali(day)}</span>
      </form>
    ) : null

  return (
    <div className="space-y-4">
      <PageHeader
        title="گزارش‌ها"
        subtitle="همهٔ گزارش‌ها از دفتر کل دوطرفه و در لحظه محاسبه می‌شوند · بازه‌های پیش‌فرض بر اساس ماه و سال شمسی‌اند"
      />

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/app/reports?tab=${t.key}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              tab === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {rangeForm}
      {dayForm}

      {tab === 'income' ? <IncomeReport orgId={ctx.orgId} from={from} to={to} /> : null}
      {tab === 'balance' ? <BalanceReport orgId={ctx.orgId} to={today} /> : null}
      {tab === 'trial' ? <TrialReport orgId={ctx.orgId} /> : null}
      {tab === 'daily' ? <DailyReportView orgId={ctx.orgId} date={day} /> : null}
      {tab === 'cash' ? <CashReport orgId={ctx.orgId} from={from} to={to} /> : null}
      {tab === 'receivables' ? (
        <PartyList orgId={ctx.orgId} kind="customer" title="بدهکاران (مشتریان)" mode="debtors" />
      ) : null}
      {tab === 'payables' ? (
        <PartyList orgId={ctx.orgId} kind="supplier" title="بستانکاران (فروشندگان بار)" mode="creditors" />
      ) : null}
      {tab === 'partners' ? <PartyList orgId={ctx.orgId} kind="partner" title="حساب شرکا" mode="creditors" /> : null}
      {tab === 'cheques' ? <ChequeReport orgId={ctx.orgId} /> : null}
    </div>
  )
}

async function IncomeReport({ orgId, from, to }: { orgId: string; from: string; to: string }) {
  const report = await getIncomeStatement(orgId, from, to)
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--muted-foreground)]">
        دورهٔ {formatJalali(from)} تا {formatJalali(to)}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="جمع درآمدها" value={formatRial(report.totalIncome)} tone="success" />
        <StatCard label="جمع هزینه‌ها" value={formatRial(report.totalExpenses)} tone="danger" />
        <StatCard
          label="سود خالص دوره"
          value={formatRial(report.netProfit)}
          tone={report.netProfit >= 0 ? 'primary' : 'danger'}
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-bold">درآمدها</h2>
          {report.income.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)]">درآمدی در این دوره ثبت نشده است.</p>
          ) : (
            <div className="space-y-2">
              {report.income.map((i) => (
                <div key={i.code} className="flex justify-between text-xs">
                  <span className="text-[var(--muted-foreground)]">{i.name}</span>
                  <span className="font-medium tabular-nums">{formatRial(i.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-bold">هزینه‌ها</h2>
          {report.expenses.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)]">هزینه‌ای در این دوره ثبت نشده است.</p>
          ) : (
            <div className="space-y-2">
              {report.expenses.map((e) => (
                <div key={e.code} className="flex justify-between text-xs">
                  <span className="text-[var(--muted-foreground)]">{e.name}</span>
                  <span className="font-medium tabular-nums">{formatRial(e.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}

async function BalanceReport({ orgId, to }: { orgId: string; to: string }) {
  const sheet = await getBalanceSheet(orgId, to)
  const group = (title: string, rows: { code: string; name: string; amount: number }[]) => (
    <Card className="p-4">
      <h2 className="mb-2 text-sm font-bold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-xs text-[var(--muted-foreground)]">مانده‌ای ندارد.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.code} className="flex justify-between text-xs">
              <span className="text-[var(--muted-foreground)]">{r.name}</span>
              <span className="font-medium tabular-nums">{formatRial(r.amount)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--muted-foreground)]">تا تاریخ {formatJalali(to)}</p>
      <div className="grid gap-3 lg:grid-cols-2">
        {group('دارایی‌ها', sheet.assets)}
        <div className="space-y-3">
          {group('بدهی‌ها', sheet.liabilities)}
          {group('سرمایه', sheet.equity)}
          <Card className="flex justify-between p-4 text-sm font-bold">
            <span>سود انباشتهٔ دوره</span>
            <span className="tabular-nums">{formatRial(sheet.profit)}</span>
          </Card>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard label="جمع دارایی‌ها" value={formatRial(sheet.totalAssets)} tone="primary" />
        <StatCard
          label="جمع بدهی‌ها و سرمایه"
          value={formatRial(sheet.totalLiabilitiesAndEquity)}
          tone={sheet.totalAssets === sheet.totalLiabilitiesAndEquity ? 'success' : 'danger'}
          hint={sheet.totalAssets === sheet.totalLiabilitiesAndEquity ? 'تراز است ✓' : 'اختلاف تراز — بررسی شود'}
        />
      </div>
    </div>
  )
}

async function TrialReport({ orgId }: { orgId: string }) {
  const trial = await getTrialBalance(orgId)
  return (
    <div className="space-y-3">
      <StatCard
        label="وضعیت تراز"
        value={trial.balanced ? 'دفتر تراز است ✓' : 'عدم تراز — بررسی شود'}
        tone={trial.balanced ? 'success' : 'danger'}
        hint={`جمع بدهکار ${formatRial(trial.totalDebit)} · جمع بستانکار ${formatRial(trial.totalCredit)}`}
      />
      <div className="table-wrap">
        <table className="table-base">
          <thead>
            <tr>
              <th>کد</th>
              <th>حساب</th>
              <th>بدهکار</th>
              <th>بستانکار</th>
              <th>ماندهٔ طبیعی</th>
            </tr>
          </thead>
          <tbody>
            {trial.rows.map((r) => (
              <tr key={r.account.id}>
                <td className="text-xs text-[var(--muted-foreground)]" dir="ltr">
                  {r.account.code}
                </td>
                <td className="text-xs font-medium">{r.account.name}</td>
                <td className="text-xs tabular-nums">{r.debit ? formatRial(r.debit, { unit: false }) : '—'}</td>
                <td className="text-xs tabular-nums">{r.credit ? formatRial(r.credit, { unit: false }) : '—'}</td>
                <td className="text-xs font-bold tabular-nums">{formatRial(r.balance, { unit: false })}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-[var(--border)] bg-[var(--muted)]/50">
              <td colSpan={2} className="px-3 py-2.5 text-xs font-bold">
                جمع کل
              </td>
              <td className="px-3 py-2.5 text-xs font-bold tabular-nums">
                {formatRial(trial.totalDebit, { unit: false })}
              </td>
              <td className="px-3 py-2.5 text-xs font-bold tabular-nums">
                {formatRial(trial.totalCredit, { unit: false })}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}

async function DailyReportView({ orgId, date }: { orgId: string; date: string }) {
  const r = await getDailyReport(orgId, date)
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--muted-foreground)]">گزارش روز {formatJalali(date)}</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="جمع فروش امروز" value={formatRial(r.salesTotal)} tone="primary" />
        <StatCard label="دریافت‌ها" value={formatRial(r.receiptsTotal)} tone="success" />
        <StatCard label="پرداخت‌ها" value={formatRial(r.paymentsTotal)} tone="warning" />
        <StatCard
          label="خالص ورود/خروج نقد و بانک"
          value={formatRial(r.netCash)}
          tone={r.netCash >= 0 ? 'success' : 'danger'}
          hint={`ورود ${formatRial(r.cashIn)} · خروج ${formatRial(r.cashOut)}`}
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-bold">فروش به تفکیک نوع</h2>
          {r.salesByKind.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)]">امروز فروشی ثبت نشده است.</p>
          ) : (
            <div className="space-y-2">
              {r.salesByKind.map((k) => (
                <div key={k.kind} className="flex justify-between text-xs">
                  <span className="text-[var(--muted-foreground)]">
                    {k.kind === 'commission' ? 'حق‌العمل' : k.kind === 'storage' ? 'سردخانه' : 'خرید و فروش'} (
                    {toPersianDigits(k.count)} سند)
                  </span>
                  <span className="font-medium tabular-nums">{formatRial(k.total)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-bold">هزینه‌های امروز</h2>
          <div className="space-y-2 text-xs">
            <Line label="کرایه و مخارج" value={r.expenses.freight} />
            <Line label="هزینه‌های عمومی" value={r.expenses.general} />
            <Line label="حقوق و دستمزد" value={r.expenses.salary} />
            <Line label="دستمزد کارگری" value={r.expenses.labor} />
          </div>
        </Card>
      </div>
    </div>
  )
}

async function CashReport({ orgId, from, to }: { orgId: string; from: string; to: string }) {
  const rows = await getCashReport(orgId, from, to)
  if (rows.length === 0) return <EmptyState title="حساب صندوق/بانکی وجود ندارد" />
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--muted-foreground)]">
        گردش {formatJalali(from)} تا {formatJalali(to)}
      </p>
      <div className="table-wrap">
        <table className="table-base">
          <thead>
            <tr>
              <th>حساب</th>
              <th>ماندهٔ ابتدا</th>
              <th>ورود</th>
              <th>خروج</th>
              <th>ماندهٔ پایان</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.accountId}>
                <td className="text-xs font-medium">
                  {r.name}{' '}
                  <span className="text-[var(--muted-foreground)]">({r.subtype === 'cash' ? 'صندوق' : 'بانک'})</span>
                </td>
                <td className="text-xs tabular-nums">{formatRial(r.opening, { unit: false })}</td>
                <td className="text-xs tabular-nums text-[var(--success)]">{formatRial(r.inflow, { unit: false })}</td>
                <td className="text-xs tabular-nums text-[var(--destructive)]">
                  {formatRial(r.outflow, { unit: false })}
                </td>
                <td className="text-xs font-bold tabular-nums">{formatRial(r.closing, { unit: false })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

async function PartyList({
  orgId,
  kind,
  title,
  mode,
}: {
  orgId: string
  kind: 'customer' | 'supplier' | 'partner'
  title: string
  mode: 'debtors' | 'creditors'
}) {
  const rows = await getPartyBalances(orgId, kind)
  const filtered = rows
    .map((r) => ({ ...r, amount: mode === 'debtors' ? r.balance : -r.balance }))
    .filter((r) => r.amount > 0)
  const total = filtered.reduce((s, r) => s + r.amount, 0)

  if (filtered.length === 0) {
    return <EmptyState title={`${title}: موردی نیست`} description="مانده‌های باز در این دسته وجود ندارد." />
  }

  return (
    <div className="space-y-3">
      <StatCard label={`جمع ${title}`} value={formatRial(total)} tone={mode === 'debtors' ? 'danger' : 'warning'} />
      <div className="card divide-y divide-[var(--border)]">
        {filtered.map((r) => (
          <Link
            key={r.id}
            href={`/app/parties/${r.id}`}
            className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--secondary)]"
          >
            <div>
              <div className="text-sm font-bold">{r.name}</div>
              <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">{r.phone || 'بدون شماره'}</div>
            </div>
            <span className="text-sm font-bold tabular-nums">{formatRial(r.amount)}</span>
          </Link>
        ))}
      </div>
    </div>
  )
}

async function ChequeReport({ orgId }: { orgId: string }) {
  const rows = await getChequeSummary(orgId)
  if (rows.length === 0) return <EmptyState title="چکی ثبت نشده است" />
  return (
    <div className="table-wrap">
      <table className="table-base">
        <thead>
          <tr>
            <th>نوع چک</th>
            <th>وضعیت</th>
            <th>تعداد</th>
            <th>جمع مبلغ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.direction}-${r.status}`}>
              <td className="text-xs font-medium">{chequeDirectionLabels[r.direction]}</td>
              <td className="text-xs">{chequeStatusLabels[r.status as ChequeStatus]}</td>
              <td className="text-xs tabular-nums">{toPersianDigits(r.count)}</td>
              <td className="text-xs font-bold tabular-nums">{formatRial(r.total, { unit: false })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between">
      <span className="text-[var(--muted-foreground)]">{label}</span>
      <span className="font-medium tabular-nums">{formatRial(value)}</span>
    </div>
  )
}
