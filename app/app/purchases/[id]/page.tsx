import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { getPurchaseDetail } from '@/lib/services/purchases'
import { getOrgById } from '@/lib/services/common'
import { voidPurchaseAction } from '@/app/actions/purchases'
import { PurchaseInvoice, type PurchaseInvoiceCopy } from '@/components/invoice/purchase-invoice'
import { CopySwitcher } from '@/components/invoice/copy-switcher'
import { PrintButton } from '@/components/print-button'
import { VoidForm } from '@/components/forms/finance-forms'
import { Card, Money, PageHeader, SectionTitle } from '@/components/ui'
import { formatJalali } from '@/lib/dates'
import { formatRial, toPersianDigits } from '@/lib/money'
import { purchaseKindLabels } from '@/lib/domain'

export const metadata = { title: 'سند خرید' }

type Params = Promise<{ id: string }>
type Search = Promise<{ copy?: string }>

export default async function PurchaseDetailPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const ctx = await requirePagePermission('purchases.view')
  const { id } = await params
  const { copy: copyParam } = await searchParams
  const detail = await getPurchaseDetail(ctx.orgId, id)
  if (!detail) notFound()
  const { purchase, items, expenses, partners, lot } = detail
  const org = await getOrgById(ctx.orgId)
  const copy: PurchaseInvoiceCopy = copyParam === 'seller' ? 'seller' : 'buyer'

  return (
    <div className="space-y-5">
      <div className="no-print">
        <PageHeader
          title={`سند خرید شماره ${toPersianDigits(purchase.number)}`}
          subtitle={`${detail.supplierName} · ${formatJalali(purchase.date)} · ${purchaseKindLabels[purchase.kind]}`}
          back={{ href: '/app/purchases', label: 'خریدها' }}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <PrintButton label="چاپ فاکتور" />
              {purchase.status === 'posted' && hasPermission(ctx, 'purchases.void') ? (
                <VoidForm action={voidPurchaseAction} id={purchase.id} />
              ) : null}
            </div>
          }
        />
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-[var(--muted-foreground)]">نسخهٔ چاپی:</span>
          <CopySwitcher
            basePath={`/app/purchases/${purchase.id}`}
            current={copy}
            options={[
              { value: 'buyer', label: 'نسخهٔ خریدار' },
              { value: 'seller', label: 'نسخهٔ فروشنده' },
            ]}
          />
        </div>
      </div>

      <PurchaseInvoice
        data={{
          purchase,
          supplierName: detail.supplierName,
          supplierPhone: detail.supplierPhone,
          supplierAddress: detail.supplierAddress,
          items,
          expenses,
          lot: lot ? { title: lot.title, lotNo: lot.lotNo } : null,
          orgName: org.name,
          orgPhone: org.phone,
          orgAddress: org.address,
          footer: (org.settings as { printFooter?: string } | null)?.printFooter ?? '',
          copy,
        }}
      />

      <div className="no-print grid gap-3 sm:grid-cols-2">
        <Card className="space-y-2 p-4 text-sm">
          <SectionTitle>جمع‌ها</SectionTitle>
          <div className="flex justify-between text-xs">
            <span className="text-[var(--muted-foreground)]">جمع بار</span>
            <span className="tabular-nums">{formatRial(purchase.subtotal)}</span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-[var(--muted-foreground)]">کرایه و مخارج</span>
            <span className="tabular-nums">{formatRial(purchase.expenseTotal)}</span>
          </div>
          <div className="flex justify-between border-t border-[var(--border)] pt-2 font-bold">
            <span>جمع کل</span>
            <span className="tabular-nums">{formatRial(purchase.total)}</span>
          </div>
        </Card>

        <Card className="space-y-2 p-4 text-sm">
          <SectionTitle>اطلاعات داخلی</SectionTitle>
          {expenses.length > 0 ? (
            <div className="space-y-1 text-xs">
              {expenses.map((e) => (
                <div key={e.id} className="flex justify-between">
                  <span className="text-[var(--muted-foreground)]">{e.title}</span>
                  <span className="tabular-nums">{formatRial(e.amount)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--muted-foreground)]">هزینهٔ جانبی ثبت نشده است.</p>
          )}
          {partners.length > 0 ? (
            <p className="text-[11px] text-[var(--muted-foreground)]">
              شرکای سند: {partners.map((p) => p.partnerName).join('، ')}
            </p>
          ) : null}
          {lot ? (
            <div className="border-t border-[var(--border)] pt-2">
              <Link href={`/app/storage/${lot.id}`} className="text-xs font-bold text-[var(--primary)]">
                بار سردخانه {lot.lotNo} — {lot.title} ←
              </Link>
            </div>
          ) : null}
          <div className="border-t border-[var(--border)] pt-2">
            <Link href={`/app/parties/${purchase.supplierId}`} className="text-xs font-bold text-[var(--primary)]">
              صورتحساب فروشنده ←
            </Link>
          </div>
          <div className="pt-1 text-[11px] text-[var(--muted-foreground)]">
            مبلغ قابل پرداخت به فروشنده: <Money value={purchase.subtotal} />
          </div>
        </Card>
      </div>
    </div>
  )
}
