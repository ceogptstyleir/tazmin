import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { getSaleDetail, getSaleJournal } from '@/lib/services/sales'
import { getOrgById } from '@/lib/services/common'
import { SaleInvoice, type SaleInvoiceCopy } from '@/components/invoice/sale-invoice'
import { CopySwitcher } from '@/components/invoice/copy-switcher'
import { PrintButton } from '@/components/print-button'
import { ShareButton, VoidForm } from '@/components/forms/finance-forms'
import { voidSaleAction } from '@/app/actions/sales'
import { PageHeader, SectionTitle, Badge } from '@/components/ui'
import { formatJalaliDateTime } from '@/lib/dates'
import { formatBps, formatRial, toPersianDigits } from '@/lib/money'
import { canSeePartnerAmounts, canSeeSaleJournal } from '@/lib/domain'

export const metadata = { title: 'سند فروش' }

type Params = Promise<{ id: string }>
type Search = Promise<{ copy?: string }>

export default async function SaleDetailPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const ctx = await requirePagePermission('sales.view')
  const { id } = await params
  const { copy: copyParam } = await searchParams
  const detail = await getSaleDetail(ctx.orgId, id)
  if (!detail) notFound()

  const org = await getOrgById(ctx.orgId)
  const isCommission = detail.sale.kind === 'commission'
  const copy: SaleInvoiceCopy = isCommission && copyParam === 'seller' ? 'seller' : 'customer'

  // سند دفتر کل متناظر (شفافیت حسابداری) — فقط برای دارندگان مجوز «خوانده» می‌شود؛
  // در فروش خرید‌وفروش/سردخانه ردیف بهای تمام‌شده و سود شرکا را دارد.
  const canSeeJournal = canSeeSaleJournal(ctx.permissions, detail.sale.kind)
  const journal =
    detail.sale.journalEntryId && canSeeJournal ? await getSaleJournal(ctx.orgId, detail.sale.journalEntryId) : null
  // مبلغ سهم شریک از سود محاسبه می‌شود؛ بدون مجوز فقط نام و درصد شریک نشان داده می‌شود
  const showPartnerAmounts = canSeePartnerAmounts(ctx.permissions, detail.sale.kind)
  const canShare = hasPermission(ctx, 'sales.share')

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
              {detail.sale.status === 'posted' && canShare ? (
                <ShareButton saleId={detail.sale.id} shared={Boolean(detail.sale.shareToken)} />
              ) : null}
              {detail.sale.status === 'posted' && hasPermission(ctx, 'sales.void') ? (
                <VoidForm action={voidSaleAction} id={detail.sale.id} />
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
              .map((p) =>
                showPartnerAmounts
                  ? `${p.partnerName} (${formatBps(p.shareBps)} — ${formatRial(p.shareAmount)})`
                  : `${p.partnerName} (${formatBps(p.shareBps)})`,
              )
              .join(' · ')}
          </span>
          {showPartnerAmounts ? null : (
            <span className="text-[var(--muted-foreground)]">
              — مبلغ سهم هر شریک بر پایهٔ بهای تمام‌شدهٔ بار محاسبه می‌شود و فقط دارندگان مجوز آن را می‌بینند.
            </span>
          )}
        </div>
      ) : null}

      {journal ? (
        <div className="no-print">
          <SectionTitle
            extra={
              <Link href={`/app/parties/${detail.sale.customerId}`} className="text-xs font-bold text-[var(--primary)]">
                صورتحساب مشتری
              </Link>
            }
          >
            سند دفتر کل #{toPersianDigits(journal.entry.number)} — {journal.entry.description}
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
                {journal.lines.map((l, idx) => (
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
