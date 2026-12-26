import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { getPartyStatement } from '@/lib/services/parties'
import { PartyForm } from '@/components/forms/party-forms'
import { Badge, Card, Money, PageHeader, SectionTitle } from '@/components/ui'
import { partyKindLabels } from '@/lib/domain'
import { formatJalali } from '@/lib/dates'
import { formatRial } from '@/lib/money'

export const metadata = { title: 'صورتحساب طرف‌حساب' }

type Params = Promise<{ id: string }>
type SearchParams = Promise<{ from?: string; to?: string }>

export default async function PartyPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const ctx = await requirePagePermission('parties.view')
  const { id } = await params
  const sp = await searchParams
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from : undefined
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to : undefined

  const statement = await getPartyStatement(ctx.orgId, id, { from, to })
  if (!statement) notFound()

  const { party, opening, lines, closing, totalDebit, totalCredit } = statement
  const owesUs = party.kind === 'customer' ? closing : -closing
  const canManage = hasPermission(ctx, 'parties.manage')
  const canFinance = hasPermission(ctx, 'finance.create') && party.kind !== 'customer'

  return (
    <div className="space-y-5">
      <PageHeader
        title={party.name}
        subtitle={`${partyKindLabels[party.kind]}${party.phone ? ` · ${party.phone}` : ''}`}
        back={{ href: '/app/parties', label: 'همهٔ طرف‌حساب‌ها' }}
        action={
          <div className="flex gap-2">
            {hasPermission(ctx, 'finance.create') && party.kind !== 'supplier' ? (
              <Link href={`/app/finance/new?partyId=${party.id}&kind=receipt`} className="btn-primary h-10 px-3 text-xs">
                دریافت
              </Link>
            ) : null}
            {canFinance ? (
              <Link href={`/app/finance/new?partyId=${party.id}&kind=payment`} className="btn-secondary h-10 px-3 text-xs">
                پرداخت
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-[var(--muted-foreground)]">ماندهٔ حساب</div>
          <div className={`mt-1 text-lg font-extrabold ${owesUs > 0 ? 'text-[var(--destructive)]' : owesUs < 0 ? 'text-[var(--success)]' : ''}`}>
            {formatRial(Math.abs(owesUs))}
          </div>
          <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
            {owesUs > 0 ? 'بدهکار به ما' : owesUs < 0 ? 'طلبکار از ما' : 'تسویه'}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--muted-foreground)]">گردش دوره — بدهکار</div>
          <div className="mt-1 text-lg font-extrabold tabular-nums">{formatRial(totalDebit)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--muted-foreground)]">گردش دوره — بستانکار</div>
          <div className="mt-1 text-lg font-extrabold tabular-nums">{formatRial(totalCredit)}</div>
        </Card>
      </div>

      <div>
        <SectionTitle
          extra={
            <form method="get" className="flex items-center gap-1.5">
              <input type="date" name="from" defaultValue={from} className="h-8 rounded-lg border border-[var(--input)] px-2 text-xs" dir="ltr" />
              <span className="text-[11px] text-[var(--muted-foreground)]">تا</span>
              <input type="date" name="to" defaultValue={to} className="h-8 rounded-lg border border-[var(--input)] px-2 text-xs" dir="ltr" />
              <button type="submit" className="h-8 rounded-lg bg-[var(--secondary)] px-3 text-xs font-medium">
                فیلتر
              </button>
            </form>
          }
        >
          صورتحساب
        </SectionTitle>
        <div className="table-wrap">
          <table className="table-base">
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>سند</th>
                <th>شرح</th>
                <th>بدهکار</th>
                <th>بستانکار</th>
                <th>مانده</th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-[var(--muted)]/50">
                <td colSpan={5} className="text-xs font-medium text-[var(--muted-foreground)]">
                  ماندهٔ ابتدای دوره
                </td>
                <td className="text-xs font-bold tabular-nums">{formatRial(opening, { unit: false })}</td>
              </tr>
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[var(--muted-foreground)]">
                    گردشی در این بازه ثبت نشده است.
                  </td>
                </tr>
              ) : (
                lines.map((l, idx) => (
                  <tr key={`${l.entryId}-${idx}`}>
                    <td className="whitespace-nowrap text-xs">{formatJalali(l.date)}</td>
                    <td className="whitespace-nowrap text-xs text-[var(--muted-foreground)]">#{l.entryNumber}</td>
                    <td className="min-w-48 text-xs">{l.description}</td>
                    <td className="whitespace-nowrap text-xs tabular-nums">{l.debit ? formatRial(l.debit, { unit: false }) : '—'}</td>
                    <td className="whitespace-nowrap text-xs tabular-nums">{l.credit ? formatRial(l.credit, { unit: false }) : '—'}</td>
                    <td className="whitespace-nowrap text-xs font-bold tabular-nums">{formatRial(l.running, { unit: false })}</td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-[var(--border)] bg-[var(--muted)]/50">
                <td colSpan={3} className="px-3 py-2.5 text-xs font-bold">
                  جمع / ماندهٔ پایان دوره
                </td>
                <td className="px-3 py-2.5 text-xs font-bold tabular-nums">{formatRial(totalDebit, { unit: false })}</td>
                <td className="px-3 py-2.5 text-xs font-bold tabular-nums">{formatRial(totalCredit, { unit: false })}</td>
                <td className="px-3 py-2.5 text-xs font-extrabold tabular-nums">{formatRial(closing, { unit: false })}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {canManage ? (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-bold">ویرایش اطلاعات طرف‌حساب</summary>
          <div className="mt-3">
            <PartyForm
              party={{
                id: party.id,
                kind: party.kind,
                name: party.name,
                phone: party.phone,
                nationalId: party.nationalId,
                address: party.address,
                note: party.note,
              }}
            />
            {party.openingBalance !== 0 ? (
              <p className="mt-3 text-[11px] text-[var(--muted-foreground)]">
                ماندهٔ اولیه ثبت‌شده: <Money value={party.openingBalance} /> — پس از ثبت سند قابل تغییر نیست.
              </p>
            ) : null}
          </div>
        </details>
      ) : null}

      {party.note ? (
        <Card className="p-4 text-xs leading-6 text-[var(--muted-foreground)]">
          <Badge tone="neutral">یادداشت</Badge>
          <p className="mt-2">{party.note}</p>
        </Card>
      ) : null}
    </div>
  )
}
