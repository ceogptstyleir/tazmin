import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth-guards'
import { listParties } from '@/lib/services/parties'
import { listMoneyAccounts } from '@/lib/services/org'
import { CashEntryForm, LoanForm, SettlementForm, TransferForm } from '@/components/forms/finance-forms'
import { PageHeader } from '@/components/ui'
import { settlementKindLabels } from '@/lib/domain'

export const metadata = { title: 'سند مالی جدید' }

type SearchParams = Promise<{ type?: string; kind?: string; partyId?: string }>

const types = [
  { key: 'settlement', label: 'دریافت / پرداخت' },
  { key: 'transfer', label: 'انتقال وجه' },
  { key: 'cash', label: 'سود بانکی / حقوق / هزینه' },
  { key: 'loan', label: 'تسهیلات' },
] as const

export default async function NewFinancePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('finance.create')
  const sp = await searchParams
  const type = types.some((t) => t.key === sp.type) ? (sp.type as (typeof types)[number]['key']) : 'settlement'

  const [parties, accounts] = await Promise.all([
    type === 'settlement' ? listParties(ctx.orgId, { onlyActive: true }) : Promise.resolve([]),
    listMoneyAccounts(ctx.orgId),
  ])
  const accountOptions = accounts.map((a) => ({ id: a.id, name: a.name, subtype: a.subtype }))

  return (
    <div className="space-y-4">
      <PageHeader
        title="سند مالی جدید"
        subtitle="دریافت، پرداخت، انتقال وجه، سود بانکی، حقوق و تسهیلات"
        back={{ href: '/app/finance', label: 'دریافت و پرداخت' }}
      />

      <div className="flex flex-wrap gap-1.5">
        {types.map((t) => (
          <Link
            key={t.key}
            href={`/app/finance/new?type=${t.key}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              type === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <div className="card p-4">
        {type === 'settlement' ? (
          <>
            <h2 className="mb-3 text-sm font-bold">
              {sp.kind === 'payment' ? settlementKindLabels.payment : settlementKindLabels.receipt} — نقد، چک یا کارت به
              کارت / ساتنا / پایا
            </h2>
            <SettlementForm
              parties={parties.map((p) => ({ id: p.id, name: p.name, kind: p.kind }))}
              accounts={accountOptions}
              initialKind={sp.kind === 'payment' ? 'payment' : 'receipt'}
              initialPartyId={sp.partyId ?? ''}
            />
          </>
        ) : null}
        {type === 'transfer' ? (
          <>
            <h2 className="mb-3 text-sm font-bold">انتقال وجه بین صندوق و بانک‌ها</h2>
            <TransferForm accounts={accountOptions} />
          </>
        ) : null}
        {type === 'cash' ? (
          <>
            <h2 className="mb-3 text-sm font-bold">سود بانکی، حقوق و دستمزد، هزینهٔ عمومی یا درآمد متفرقه</h2>
            <CashEntryForm accounts={accountOptions} />
          </>
        ) : null}
        {type === 'loan' ? (
          <>
            <h2 className="mb-3 text-sm font-bold">ثبت تسهیلات و جدول اقساط</h2>
            <LoanForm accounts={accountOptions} />
          </>
        ) : null}
      </div>
    </div>
  )
}
