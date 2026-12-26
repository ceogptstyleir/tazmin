import Link from 'next/link'
import { notFound } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { getSaleDetail } from '@/lib/services/sales'
import { getOrg } from '@/lib/services/common'
import { db } from '@/lib/db'
import { accounts, journalEntries, journalLines } from '@/lib/db/schema'
import { SaleInvoice, type SaleInvoiceCopy } from '@/components/invoice/sale-invoice'
import { CopySwitcher } from '@/components/invoice/copy-switcher'
import { PrintButton } from '@/components/print-button'
import { ShareButton, VoidForm } from '@/components/forms/finance-forms'
import { PageHeader, SectionTitle, Badge } from '@/components/ui'
import { formatJalaliDateTime } from '@/lib/dates'
import { formatBps, formatRial, toPersianDigits } from '@/lib/money'

export const metadata = { title: 'سند فروش' }

type Params = Promise<{ id: string }>
type Search = Promise<{ copy?: string }>

export default async function SaleDetailPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const ctx = await requirePagePermission('sales.view')
  const { id } = await params
  const { copy: copyParam } = await searchParams
  const detail = await getSaleDetail(ctx.orgId, id)
  if (!detail) notFound()

  const org = await getOrg(db, ctx.orgId)
  const isCommission = detail.sale.kind === 'commission'
  const copy: SaleInvoiceCopy = isCommission && copyParam === 'seller' ? 'seller' : 'customer'

  // سند دفتر کل متناظر (شفافیت حسابداری)
  const entryRows = detail.sale.journalEntryId
    ? await db
        .select({ entry: journalEntries })
        .from(journalEntries)
        .where(and(eq(journalEntries.orgId, ctx.orgId), eq(journalEntries.id, detail.sale.journalEntryId)))
        .limit(1)
    : []
  const entry = entryRows[0]?.entry
  const lines = entry
    ? await db
        .select({
          debit: journalLines.debit,
          credit: journalLines.credit,
          memo: journalLines.memo,
          code: accounts.code,
          name: accounts.name,
        })
        .from(journalLines)
        .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
        .where(eq(journalLines.entryId, entry.id))
        .orderBy(asc(journalLines.id))
    : []

  return (
    <div className="space-y-5">
      <div className="no-print">
        <PageHeader
          title={`سند فروش شماره ${toPersianDigits(detail.sale.number)}`}
          subtitle={`${detail.customerName} · ${formatJalaliDateTime(detail.sale.createdAt)}`}
          back={{ href: '/app/sales', label: 'فروش‌ها' }}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <PrintButton label="چاپ فاکتور" />
              {detail.sale.status === 'posted' ? <ShareButton saleId={detail.sale.id} /> : null}
              {detail.sale.status === 'posted' && hasPermission(ctx, 'sales.void') ? (
                <VoidForm kind="sale" id={detail.sale.id} />
              ) : null}
            </div>
          }
        />
        {isCommission ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[var(--muted-foreground)]">نسخهٔ چاپی:</span>
            <CopySwitcher
              basePath={`/app/sales/${detail.sale.id}`}
              current={copy}
              options={[
                { value: 'customer', label: 'نسخهٔ مشتری' },
                { value: 'seller', label: 'نسخهٔ فروشندهٔ بار' },
              ]}
            />
          </div>
        ) : null}
        {detail.sale.status === 'void' ? (
          <div className="mb-3">
            <Badge tone="danger">این سند ابطال شده و سند معکوس آن در دفتر کل ثبت است.</Badge>
          </div>
        ) : null}
      </div>

      <SaleInvoice
        data={{
          sale: detail.sale,
          customerName: detail.customerName,
          customerPhone: detail.customerPhone,
          customerAddress: detail.customerAddress,
          supplierName: detail.supplierName,
          supplierPhone: detail.supplierPhone,
          supplierAddress: detail.supplierAddress,
          lotTitle: detail.lotTitle,
          items: detail.items,
          expenses: detail.expenses,
          orgName: org.name,
          orgPhone: org.phone,
          orgAddress: org.address,
          footer: (org.settings as { printFooter?: string } | null)?.printFooter ?? '',
          copy,
        }}
      />

      {detail.partners.length > 0 ? (
        <div className="no-print rounded-2xl border border-dashed border-[var(--border)] bg-white/70 px-4 py-3 text-xs">
          <span className="font-bold">شرکای این سند (اطلاعات داخلی — در فاکتور چاپ نمی‌شود): </span>
          <span className="text-[var(--muted-foreground)]">
            {detail.partners
              .map((p) => `${p.partnerName} (${formatBps(p.shareBps)} — ${formatRial(p.shareAmount)})`)
              .join(' · ')}
          </span>
        </div>
      ) : null}

      {entry ? (
        <div className="no-print">
          <SectionTitle
            extra={
              <Link href={`/app/parties/${detail.sale.customerId}`} className="text-xs font-bold text-[var(--primary)]">
                صورتحساب مشتری
              </Link>
            }
          >
            سند دفتر کل #{toPersianDigits(entry.number)} — {entry.description}
          </SectionTitle>
          <div className="table-wrap">
            <table className="table-base">
              <thead>
                <tr>
                  <th>کد</th>
                  <th>حساب</th>
                  <th>شرح</th>
                  <th>بدهکار</th>
                  <th>بستانکار</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="text-xs text-[var(--muted-foreground)]" dir="ltr">
                      {l.code}
                    </td>
                    <td className="text-xs font-medium">{l.name}</td>
                    <td className="text-xs text-[var(--muted-foreground)]">{l.memo ?? '—'}</td>
                    <td className="text-xs tabular-nums">{l.debit ? formatRial(l.debit, { unit: false }) : '—'}</td>
                    <td className="text-xs tabular-nums">{l.credit ? formatRial(l.credit, { unit: false }) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  )
}
