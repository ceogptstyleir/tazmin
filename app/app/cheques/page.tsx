import Link from 'next/link'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { listCheques } from '@/lib/services/finance'
import { getChequeSummary } from '@/lib/services/reports'
import { listMoneyAccounts } from '@/lib/services/org'
import { ChequeActionForm, VoidForm } from '@/components/forms/finance-forms'
import { undoChequeEventAction } from '@/app/actions/finance'
import { Badge, EmptyState, PageHeader, StatCard } from '@/components/ui'
import { Pagination } from '@/components/pagination'
import { formatJalali } from '@/lib/dates'
import { formatRial, toPersianDigits } from '@/lib/money'
import {
  chequeDirectionLabels,
  chequeStatusLabels,
  chequeStatuses,
  type ChequeDirection,
  type ChequeStatus,
} from '@/lib/domain'
import { pageParamSchema } from '@/lib/validation/schemas'

export const metadata = { title: 'چک‌ها' }

type SearchParams = Promise<{ status?: string; direction?: string; page?: string }>

const statusTone: Record<ChequeStatus, 'neutral' | 'success' | 'danger' | 'warning' | 'primary'> = {
  in_hand: 'primary',
  deposited: 'warning',
  cleared: 'success',
  bounced: 'danger',
  returned: 'danger',
  cashed: 'success',
  issued: 'warning',
  paid: 'success',
  canceled: 'neutral',
}

/** وضعیت اولیهٔ هر نوع چک (قبل از هر تغییری) */
const initialStatus: Record<'received' | 'issued', ChequeStatus> = { received: 'in_hand', issued: 'issued' }

export default async function ChequesPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('finance.view')
  const sp = await searchParams
  const status = chequeStatuses.includes(sp.status as ChequeStatus) ? (sp.status as ChequeStatus) : undefined
  const direction =
    sp.direction === 'received' || sp.direction === 'issued' ? (sp.direction as ChequeDirection) : undefined
  const page = pageParamSchema.parse(sp.page)

  // «همه» یعنی همهٔ وضعیت‌ها؛ انتخاب وضعیت خاص فقط همان را می‌آورد
  const result = await listCheques(ctx.orgId, { status: status ?? 'all', direction, page })
  const [summary, accounts] = await Promise.all([getChequeSummary(ctx.orgId), listMoneyAccounts(ctx.orgId)])
  const cheques = result.rows
  const canManage = hasPermission(ctx, 'cheques.manage')
  const accountOptions = accounts.map((a) => ({ id: a.id, name: a.name, subtype: a.subtype }))

  const sumStatus = (dir: 'received' | 'issued', statuses: string[]) =>
    summary.filter((s) => s.direction === dir && statuses.includes(s.status)).reduce((acc, s) => acc + s.total, 0)

  return (
    <div className="space-y-4">
      <PageHeader title="چک‌ها" subtitle="چرخهٔ کامل چک‌های دریافتی و پرداختی" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="چک‌های نزد صندوق" value={formatRial(sumStatus('received', ['in_hand']))} tone="primary" />
        <StatCard label="در جریان وصول" value={formatRial(sumStatus('received', ['deposited']))} tone="warning" />
        <StatCard
          label="چک‌های برگشتی"
          value={formatRial(sumStatus('received', ['bounced', 'returned']))}
          tone="danger"
        />
        <StatCard label="چک‌های پرداختنی (صادره)" value={formatRial(sumStatus('issued', ['issued']))} tone="warning" />
      </div>

      <div className="card space-y-3 p-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: '', label: 'همه' },
            { key: 'received', label: chequeDirectionLabels.received },
            { key: 'issued', label: chequeDirectionLabels.issued },
          ].map((t) => {
            const active = (direction ?? '') === t.key
            const params = new URLSearchParams()
            if (t.key) params.set('direction', t.key)
            if (status) params.set('status', status)
            return (
              <Link
                key={t.key}
                href={params.size ? `/app/cheques?${params.toString()}` : '/app/cheques'}
                className={`rounded-full px-3 py-1.5 text-xs font-medium ${active ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'}`}
              >
                {t.label}
              </Link>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-3">
          {chequeStatuses.map((s) => {
            const active = status === s
            const params = new URLSearchParams()
            params.set('status', s)
            if (direction) params.set('direction', direction)
            return (
              <Link
                key={s}
                href={`/app/cheques?${params.toString()}`}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${active ? 'bg-[var(--foreground)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'}`}
              >
                {chequeStatusLabels[s]}
              </Link>
            )
          })}
          {status ? (
            <Link
              href={direction ? `/app/cheques?direction=${direction}` : '/app/cheques'}
              className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--destructive)]"
            >
              حذف فیلتر وضعیت
            </Link>
          ) : null}
        </div>
      </div>

      {cheques.length === 0 ? (
        <EmptyState
          title="چکی پیدا نشد"
          description="چک‌ها هنگام ثبت دریافت/پرداخت با چک یا پرداخت کرایه با دسته‌چک به‌صورت خودکار ساخته می‌شوند."
        />
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {cheques.map((c) => {
            // آخرین تغییر وضعیت چک‌هایی که از وضعیت اولیه خارج شده‌اند قابل برگرداندن است
            const undoable = canManage && c.status !== initialStatus[c.direction] && c.status !== 'canceled'
            return (
              <div key={c.id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold">چک {toPersianDigits(c.chequeNo)}</span>
                      <Badge tone={c.direction === 'received' ? 'primary' : 'warning'}>
                        {chequeDirectionLabels[c.direction]}
                      </Badge>
                      <Badge tone={statusTone[c.status]}>{chequeStatusLabels[c.status]}</Badge>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                      {c.partyName} · {c.bankName} · سررسید {formatJalali(c.dueDate)}
                      {c.description ? ` · ${c.description}` : ''}
                    </div>
                  </div>
                  <div className={`shrink-0 text-left ${c.status === 'canceled' ? 'line-through opacity-60' : ''}`}>
                    <div className="text-sm font-bold tabular-nums">{formatRial(c.amount)}</div>
                  </div>
                </div>
                {canManage ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <ChequeActionForm
                      cheque={{
                        id: c.id,
                        direction: c.direction,
                        status: c.status,
                        partyName: c.partyName,
                        amount: c.amount,
                        chequeNo: c.chequeNo,
                      }}
                      accounts={accountOptions}
                    />
                    {undoable ? (
                      <VoidForm
                        action={undoChequeEventAction}
                        id={c.id}
                        label="برگرداندن آخرین وضعیت"
                        confirmLabel="تأیید برگرداندن"
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      <Pagination result={result} basePath="/app/cheques" params={{ status, direction }} />
    </div>
  )
}
