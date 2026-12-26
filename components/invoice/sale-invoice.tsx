import { Boxes, ReceiptText, Truck } from 'lucide-react'
import type { Sale, SaleExpense, SaleItem } from '@/lib/db/schema'
import {
  paymentMethodLabels,
  saleKindLabels,
  saleModeLabels,
  saleTypeLabels,
  type PaymentMethod,
  type SaleKind,
  type SaleMode,
  type SaleType,
} from '@/lib/domain'
import { formatBps, formatKg, formatRial, toPersianDigits } from '@/lib/money'
import {
  ExpensesPanel,
  InvoiceFooter,
  InvoiceHeader,
  InvoiceSheet,
  InvoiceTable,
  MetaChips,
  PartyCard,
  RowIndex,
  SignatureStrip,
  SummaryPanel,
  WordsCard,
  type InvoiceColumn,
  type InvoiceRow,
  type SummaryRow,
} from '@/components/invoice/parts'

export type SaleInvoiceCopy = 'customer' | 'seller'

export type SaleInvoiceData = {
  sale: Sale
  customerName: string
  customerPhone?: string | null
  customerAddress?: string | null
  supplierName?: string | null
  supplierPhone?: string | null
  supplierAddress?: string | null
  lotTitle?: string | null
  items: SaleItem[]
  expenses: SaleExpense[]
  orgName: string
  orgPhone?: string | null
  orgAddress?: string | null
  footer?: string | null
  /** نسخهٔ مشتری (مبلغ قابل پرداخت) یا نسخهٔ فروشندهٔ بار (مبلغ خالص قابل دریافت) */
  copy?: SaleInvoiceCopy
}

const TITLES: Record<SaleKind, { eyebrow: string; title: string }> = {
  commission: { eyebrow: 'فروش حق‌العمل', title: 'صافی فروش' },
  trade: { eyebrow: 'فروش آزاد', title: 'فاکتور فروش' },
  storage: { eyebrow: 'فروش از سردخانه', title: 'فاکتور فروش' },
}

/** فاکتور/صافی فروش — قابل استفاده در پنل، چاپ و صفحهٔ اشتراک عمومی */
export function SaleInvoice({ data }: { data: SaleInvoiceData }) {
  const { sale, items, expenses } = data
  const kind = sale.kind as SaleKind
  const isCommission = kind === 'commission'
  const copy: SaleInvoiceCopy = isCommission ? (data.copy ?? 'customer') : 'customer'
  const isSellerCopy = copy === 'seller'

  const title = TITLES[kind]
  const supplierNet = sale.subtotal - sale.commissionTotal - sale.laborTotal - sale.expenseTotal
  const copyLabel = isSellerCopy ? 'نسخهٔ فروشندهٔ بار' : 'نسخهٔ مشتری'

  /* ستون‌های جدول بر اساس داده‌های واقعی سند نمایش داده می‌شوند */
  const showCount = items.some((i) => i.count > 0)
  const showGross = items.some((i) => i.grossWeightG > 0)
  const showTare = items.some((i) => i.tareWeightG > 0)
  const showNet = items.some((i) => i.netWeightG > 0)
  const showCommission = isCommission && items.some((i) => i.commissionBps > 0 || i.commissionAmount > 0)
  const pricePerKg = (sale.mode as SaleMode) !== 'count'

  const columns: InvoiceColumn[] = [
    { key: 'index', label: '#', align: 'center' },
    { key: 'desc', label: 'شرح کالا' },
    ...(showCount ? [{ key: 'count', label: 'تعداد', align: 'center' as const }] : []),
    ...(showGross ? [{ key: 'gross', label: 'وزن با ظرف', align: 'end' as const }] : []),
    ...(showTare ? [{ key: 'tare', label: 'وزن ظرف', align: 'end' as const }] : []),
    ...(showNet ? [{ key: 'net', label: 'وزن خالص', align: 'end' as const }] : []),
    { key: 'price', label: 'قیمت واحد', hint: pricePerKg ? 'ریال / کیلو' : 'ریال', align: 'end' },
    { key: 'total', label: 'مبلغ ردیف', hint: 'ریال', align: 'end' },
    ...(showCommission ? [{ key: 'commission', label: 'کارمزد', hint: 'درصد · ریال', align: 'end' as const }] : []),
  ]

  const rows: InvoiceRow[] = items.map((item, index) => ({
    key: item.id,
    cells: [
      <RowIndex key="i" index={index + 1} />,
      <span key="d" className="font-bold text-[#13201c]">
        {item.description}
      </span>,
      ...(showCount ? [<span key="c" className="tabular-nums">{item.count > 0 ? toPersianDigits(item.count) : '—'}</span>] : []),
      ...(showGross ? [<span key="g" className="tabular-nums text-[#42524e]">{item.grossWeightG > 0 ? formatKg(item.grossWeightG) : '—'}</span>] : []),
      ...(showTare ? [<span key="t" className="tabular-nums text-[#42524e]">{item.tareWeightG > 0 ? formatKg(item.tareWeightG) : '—'}</span>] : []),
      ...(showNet ? [<span key="n" className="font-semibold tabular-nums">{item.netWeightG > 0 ? formatKg(item.netWeightG) : '—'}</span>] : []),
      <span key="p" className="tabular-nums text-[#42524e]">
        {formatRial(item.unitPrice, { unit: false })}
      </span>,
      <span key="l" className="font-extrabold tabular-nums">
        {formatRial(item.lineTotal, { unit: false })}
      </span>,
      ...(showCommission
        ? [
            <span key="cm" className="text-[11px] tabular-nums text-[#42524e]">
              {item.commissionBps > 0 ? (
                <>
                  <span className="font-semibold text-[#13201c]">{formatBps(item.commissionBps)}</span>
                  <span className="mx-1 text-[#9aa9a5]">·</span>
                  {formatRial(item.commissionAmount, { unit: false })}
                </>
              ) : (
                '—'
              )}
            </span>,
          ]
        : []),
    ],
  }))

  /* خلاصهٔ محاسبات: در نسخهٔ مشتری مبلغ قابل پرداخت، در نسخهٔ فروشنده مبلغ خالص دریافتی */
  const summaryRows: SummaryRow[] = isCommission
    ? isSellerCopy
      ? [
          { label: 'جمع فروش بار', value: formatRial(sale.subtotal, { unit: false }) },
          { label: 'کارمزد حق‌العمل', value: `− ${formatRial(sale.commissionTotal, { unit: false })}`, negative: true },
          { label: 'دستمزد کارگری', value: `− ${formatRial(sale.laborTotal, { unit: false })}`, negative: true },
          ...(sale.expenseTotal > 0
            ? [{ label: 'کرایه و مخارج', value: `− ${formatRial(sale.expenseTotal, { unit: false })}`, negative: true }]
            : []),
          ...(sale.rounding !== 0
            ? [{ label: 'اختلاف رُند', value: formatRial(sale.rounding, { unit: false }) }]
            : []),
        ]
      : [
          { label: 'جمع فروش بار', value: formatRial(sale.subtotal, { unit: false }) },
          ...(sale.rounding !== 0
            ? [{ label: 'اختلاف رُند', value: formatRial(sale.rounding, { unit: false }) }]
            : []),
        ]
    : [
        { label: 'جمع فروش بار', value: formatRial(sale.subtotal, { unit: false }) },
        ...(sale.rounding !== 0
          ? [{ label: 'اختلاف رُند', value: formatRial(sale.rounding, { unit: false }) }]
          : []),
      ]

  const highlightAmount = isSellerCopy ? supplierNet : sale.netTotal
  const highlightLabel = isSellerCopy ? 'مبلغ خالص قابل پرداخت به فروشندهٔ بار' : isCommission ? 'مبلغ قابل دریافت از مشتری' : 'مبلغ کل فروش'

  const signatureLabels = isCommission
    ? isSellerCopy
      ? ['مهر و امضای مجموعه', 'مهر و امضای فروشندهٔ بار', 'تاریخ تسویه']
      : ['مهر و امضای مجموعه', 'مهر و امضای مشتری', 'تاریخ تحویل بار']
    : ['مهر و امضای فروشنده', 'مهر و امضای خریدار', 'تاریخ و محل تحویل']

  const chips = [
    { label: 'نوع فروش', value: saleTypeLabels[sale.saleType as SaleType], accent: true },
    { label: 'روش محاسبه', value: saleModeLabels[sale.mode as SaleMode] },
    ...(data.lotTitle ? [{ label: 'بار سردخانه', value: data.lotTitle }] : []),
  ]

  return (
    <InvoiceSheet>
      <InvoiceHeader
        orgName={data.orgName}
        orgPhone={data.orgPhone}
        orgAddress={data.orgAddress}
        eyebrow={title.eyebrow}
        title={title.title}
        number={sale.number}
        date={sale.date}
        copyLabel={copyLabel}
        voided={sale.status === 'void'}
      />

      <div className="space-y-5 px-5 pb-6 pt-5 sm:px-9">
        {/* طرفین سند */}
        <div className="grid gap-3 sm:grid-cols-2">
          <PartyCard label="خریدار / مشتری" name={data.customerName} phone={data.customerPhone} address={data.customerAddress} tone="brand" />
          {isCommission ? (
            <PartyCard
              label="فروشندهٔ بار (بارفرست)"
              name={data.supplierName ?? '—'}
              phone={data.supplierPhone}
              address={data.supplierAddress}
              icon={<Truck className="size-3.5" strokeWidth={1.9} />}
            />
          ) : kind === 'storage' ? (
            <PartyCard
              label="بار سردخانه"
              name={data.lotTitle ?? 'بار سردخانه'}
              extra={[{ label: 'نوع سند', value: saleKindLabels[kind] }]}
              icon={<Boxes className="size-3.5" strokeWidth={1.9} />}
            />
          ) : (
            <PartyCard
              label="شرایط فروش"
              name={saleTypeLabels[sale.saleType as SaleType]}
              extra={[{ label: 'نوع سند', value: saleKindLabels[kind] }]}
              icon={<ReceiptText className="size-3.5" strokeWidth={1.9} />}
            />
          )}
        </div>

        <MetaChips items={chips} />

        <InvoiceTable columns={columns} rows={rows} />

        <ExpensesPanel
          items={expenses.map((e) => ({
            id: e.id,
            title: e.title,
            amount: e.amount,
            date: e.expenseDate,
            methodLabel: paymentMethodLabels[e.paymentMethod as PaymentMethod],
          }))}
        />

        {/* خلاصه و مبلغ به حروف */}
        <div className="grid items-start gap-4 sm:grid-cols-[1fr_1.05fr]">
          <WordsCard amount={highlightAmount} notes={sale.notes} />
          <SummaryPanel
            title={isSellerCopy ? 'تسویه با فروشندهٔ بار' : 'خلاصهٔ محاسبات'}
            rows={summaryRows}
            highlight={formatRial(highlightAmount, { unit: false })}
            highlightLabel={highlightLabel}
          />
        </div>

        <SignatureStrip labels={signatureLabels} />
      </div>

      <InvoiceFooter text={data.footer} />
    </InvoiceSheet>
  )
}
