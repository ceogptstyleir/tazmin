import Link from 'next/link'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import {
  listCashEntries,
  listLoans,
  listPaidInstallments,
  listPendingInstallments,
  listSettlements,
  listTransfers,
} from '@/lib/services/finance'
import { getAccountBalances } from '@/lib/services/reports'
import { InstallmentPayForm, VoidForm } from '@/components/forms/finance-forms'
import {
  undoInstallmentAction,
  voidCashEntryAction,
  voidLoanAction,
  voidSettlementAction,
  voidTransferAction,
} from '@/app/actions/finance'
import { Badge, Card, EmptyState, Money, PageHeader, StatCard } from '@/components/ui'
import { Pagination } from '@/components/pagination'
import { formatJalali } from '@/lib/dates'
import { formatRial, toPersianDigits } from '@/lib/money'
import { cashEntryKindLabels, docStatusLabels, loanStatusLabels, settlementKindLabels } from '@/lib/domain'
import { pageParamSchema } from '@/lib/validation/schemas'

export const metadata = { title: 'دریافت و پرداخت' }

type SearchParams = Promise<{ tab?: string; page?: string }>

const tabs = [
  { key: 'settlements', label: 'دریافت و پرداخت' },
  { key: 'cheques', label: 'چک‌ها' },
  { key: 'transfers', label: 'انتقال وجه' },
  { key: 'cash', label: 'سود بانکی و حقوق' },
  { key: 'loans', label: 'تسهیلات' },
] as const

type TabKey = (typeof tabs)[number]['key']

export default async function FinancePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('finance.view')
  const sp = await searchParams
  const tab = tabs.some((t) => t.key === sp.tab) ? (sp.tab as TabKey) : 'settlements'
  const page = pageParamSchema.parse(sp.page)
  const canVoid = hasPermission(ctx, 'finance.void')

  const balances = await getAccountBalances(ctx.orgId)
  const moneyRows = balances.filter((b) => b.account.isMoney)

  const [settlements, transfers, cashEntries, loans, installments, paidInstallments] = await Promise.all([
    tab === 'settlements' ? listSettlements(ctx.orgId, { page }) : Promise.resolve(null),
    tab === 'transfers' ? listTransfers(ctx.orgId, { page }) : Promise.resolve(null),
    tab === 'cash' ? listCashEntries(ctx.orgId, { page }) : Promise.resolve(null),
    tab === 'loans' ? listLoans(ctx.orgId) : Promise.resolve([]),
    tab === 'loans' ? listPendingInstallments(ctx.orgId) : Promise.resolve([]),
    tab === 'loans' ? listPaidInstallments(ctx.orgId) : Promise.resolve([]),
  ])

  return (
    <div className="space-y-4">
      <PageHeader
        title="دریافت و پرداخت"
        subtitle="صندوق، بانک‌ها، چک، انتقال وجه، سود بانکی، حقوق و تسهیلات"
        action={
          hasPermission(ctx, 'finance.create') ? (
            <Link href="/app/finance/new" className="btn-primary h-10 px-4 text-xs">
              ＋ سند جدید
            </Link>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {moneyRows.slice(0, 4).map((m) => (
          <StatCard
            key={m.account.id}
            label={m.account.name}
            value={formatRial(m.balance)}
            tone={m.balance >= 0 ? 'success' : 'danger'}
            hint={m.account.subtype === 'cash' ? 'صندوق' : 'بانک'}
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === 'settlements' ? '/app/finance' : `/app/finance?tab=${t.key}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              tab === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === 'settlements' && settlements ? (
        settlements.rows.length === 0 ? (
          <EmptyState
            title="دریافت یا پرداختی ثبت نشده است"
            description="دریافت از مشتری (نقد/چک/کارت به کارت)، پرداخت به فروشندگان و شرکا، و بازگرداندن وجه به هر طرف‌حساب را اینجا ثبت کنید."
          />
        ) : (
          <>
            <div className="card divide-y divide-[var(--border)]">
              {settlements.rows.map((s) => {
                const total = s.cashAmount + s.chequeAmount + s.transferAmount
                return (
                  <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold">{s.partyName}</span>
                        <Badge tone={s.kind === 'receipt' ? 'success' : 'warning'}>
                          {settlementKindLabels[s.kind]}
                        </Badge>
                        {s.cashAmount > 0 ? <Badge tone="neutral">نقد</Badge> : null}
                        {s.chequeAmount > 0 ? <Badge tone="neutral">چک</Badge> : null}
                        {s.transferAmount > 0 ? <Badge tone="neutral">بانک</Badge> : null}
                        {s.status === 'void' ? <Badge tone="danger">{docStatusLabels.void}</Badge> : null}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                        شماره {toPersianDigits(s.number)} · {formatJalali(s.date)}
                        {s.description ? ` · ${s.description}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <div
                        className={`text-sm font-bold tabular-nums ${s.kind === 'receipt' ? 'text-[var(--success)]' : 'text-[var(--warning)]'} ${s.status === 'void' ? 'line-through opacity-60' : ''}`}
                      >
                        {s.kind === 'receipt' ? '+' : '−'} {formatRial(total, { unit: false })}
                      </div>
                      {canVoid && s.status === 'posted' ? <VoidForm action={voidSettlementAction} id={s.id} /> : null}
                    </div>
                  </div>
                )
              })}
            </div>
            <Pagination result={settlements} basePath="/app/finance" params={{ tab }} />
          </>
        )
      ) : null}

      {tab === 'cheques' ? (
        <Card className="p-5 text-xs leading-6 text-[var(--muted-foreground)]">
          مدیریت چرخهٔ چک‌ها (نزد صندوق، واگذاری به بانک، وصول، برگشت، نقد و پرداخت دسته‌چک) در بخش{' '}
          <Link href="/app/cheques" className="font-bold text-[var(--primary)]">
            چک‌ها
          </Link>{' '}
          انجام می‌شود.
        </Card>
      ) : null}

      {tab === 'transfers' && transfers ? (
        transfers.rows.length === 0 ? (
          <EmptyState
            title="انتقال وجهی ثبت نشده است"
            description="انتقال بین صندوق و بانک‌ها را از «سند جدید» ثبت کنید."
          />
        ) : (
          <>
            <div className="card divide-y divide-[var(--border)]">
              {transfers.rows.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-sm font-bold">
                      {t.fromName} <span className="text-[var(--muted-foreground)]">←</span> {t.toName}
                      {t.status === 'void' ? <Badge tone="danger">{docStatusLabels.void}</Badge> : null}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                      شماره {toPersianDigits(t.number)} · {formatJalali(t.date)}
                      {t.description ? ` · ${t.description}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Money
                      value={t.amount}
                      className={`text-sm font-bold ${t.status === 'void' ? 'line-through opacity-60' : ''}`}
                    />
                    {canVoid && t.status === 'posted' ? <VoidForm action={voidTransferAction} id={t.id} /> : null}
                  </div>
                </div>
              ))}
            </div>
            <Pagination result={transfers} basePath="/app/finance" params={{ tab }} />
          </>
        )
      ) : null}

      {tab === 'cash' && cashEntries ? (
        cashEntries.rows.length === 0 ? (
          <EmptyState
            title="سند نقدی ثبت نشده است"
            description="سود بانکی، حقوق کارکنان، هزینه‌های عمومی و درآمد متفرقه را اینجا ثبت کنید."
          />
        ) : (
          <>
            <div className="card divide-y divide-[var(--border)]">
              {cashEntries.rows.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold">{e.title}</span>
                      <Badge tone={e.kind === 'bank_profit' || e.kind === 'other_income' ? 'success' : 'warning'}>
                        {cashEntryKindLabels[e.kind]}
                      </Badge>
                      {e.status === 'void' ? <Badge tone="danger">{docStatusLabels.void}</Badge> : null}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                      شماره {toPersianDigits(e.number)} · {formatJalali(e.date)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Money
                      value={e.amount}
                      className={`text-sm font-bold ${e.status === 'void' ? 'line-through opacity-60' : ''}`}
                    />
                    {canVoid && e.status === 'posted' ? <VoidForm action={voidCashEntryAction} id={e.id} /> : null}
                  </div>
                </div>
              ))}
            </div>
            <Pagination result={cashEntries} basePath="/app/finance" params={{ tab }} />
          </>
        )
      ) : null}

      {tab === 'loans' ? (
        <div className="space-y-4">
          {loans.length === 0 ? (
            <EmptyState
              title="تسهیلاتی ثبت نشده است"
              description="دریافت تسهیلات و جدول اقساط آن را از «سند جدید» ثبت کنید."
            />
          ) : (
            loans.map((loan) => (
              <Card key={loan.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold">{loan.title}</span>
                      <Badge
                        tone={loan.status === 'settled' ? 'success' : loan.status === 'void' ? 'danger' : 'primary'}
                      >
                        {loanStatusLabels[loan.status]}
                      </Badge>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                      {loan.lender} · اصل {formatRial(loan.principal)} · {toPersianDigits(loan.paidCount)} از{' '}
                      {toPersianDigits(loan.totalCount)} قسط پرداخت‌شده
                      {loan.nextDueDate ? ` · قسط بعدی ${formatJalali(loan.nextDueDate)}` : ''}
                    </div>
                  </div>
                  {canVoid && loan.status === 'active' ? (
                    <VoidForm
                      action={voidLoanAction}
                      id={loan.id}
                      label="ابطال تسهیلات"
                      confirmLabel="تأیید ابطال تسهیلات"
                    />
                  ) : null}
                </div>
              </Card>
            ))
          )}
          {installments.length > 0 ? (
            <div>
              <h2 className="mb-3 text-sm font-bold">اقساط در انتظار پرداخت</h2>
              <div className="card divide-y divide-[var(--border)]">
                {installments.map((inst) => (
                  <div key={inst.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div>
                      <div className="text-xs font-bold">
                        {inst.loanTitle} — قسط {toPersianDigits(inst.seq)} · {inst.lender}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                        سررسید {formatJalali(inst.dueDate)} · اصل {formatRial(inst.principalAmount, { unit: false })} ·
                        سود {formatRial(inst.interestAmount, { unit: false })}
                      </div>
                    </div>
                    {hasPermission(ctx, 'finance.create') ? (
                      <InstallmentPayForm installmentId={inst.id} amount={inst.principalAmount + inst.interestAmount} />
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {canVoid && paidInstallments.length > 0 ? (
            <div>
              <h2 className="mb-3 text-sm font-bold">اقساط پرداخت‌شده (برای اصلاح)</h2>
              <div className="card divide-y divide-[var(--border)]">
                {paidInstallments.map((inst) => (
                  <div key={inst.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div>
                      <div className="text-xs font-bold">
                        {inst.loanTitle} — قسط {toPersianDigits(inst.seq)} · {inst.lender}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                        پرداخت‌شده {formatJalali(inst.paidDate)} ·{' '}
                        {formatRial(inst.principalAmount + inst.interestAmount, { unit: false })} ریال
                      </div>
                    </div>
                    <VoidForm
                      action={undoInstallmentAction}
                      id={inst.id}
                      label="برگرداندن پرداخت"
                      confirmLabel="تأیید برگرداندن"
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
