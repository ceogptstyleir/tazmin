import { Boxes, Warehouse } from 'lucide-react'
import type { Purchase, PurchaseExpense, PurchaseItem } from '@/lib/db/schema'
import { paymentMethodLabels, purchaseKindLabels, type PaymentMethod, type PurchaseKind } from '@/lib/domain'
import { formatKg, formatRial, toPersianDigits } from '@/lib/money'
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

export type PurchaseInvoiceCopy = 'buyer' | 'seller'

export type PurchaseInvoiceData = {
  purchase: Purchase
  supplierName: string
  supplierPhone?: string | null
  supplierAddress?: string | null
  items: PurchaseItem[]
  expenses: PurchaseExpense[]
  lot?: { title: string; lotNo: string } | null
  orgName: string
  orgPhone?: string | null
  orgAddress?: string | null
  footer?: string | null
  copy?: PurchaseInvoiceCopy
}

/** فاکتور خرید — خرید آزاد و خرید سردخانه‌ای، برای خریدار و فروشنده */
export function PurchaseInvoice({ data }: { data: PurchaseInvoiceData }) {
  const { purchase, items, expenses, lot } = data
  const kind = purchase.kind as PurchaseKind
  const isStorage = kind === 'storage'
  const copy: PurchaseInvoiceCopy = data.copy ?? 'buyer'
  const copyLabel = copy === 'seller' ? 'نسخهٔ فروشنده' : 'نسخهٔ خریدار'

  const showCount = items.some((i) => i.count > 0)
  const showGross = items.some((i) => i.grossWeightG > 0)
  const showTare = items.some((i) => i.tareWeightG > 0)
  const showNet = items.some((i) => i.netWeightG > 0)
  const pricePerKg = items.some((i) => i.netWeightG > 0)

  const columns: InvoiceColumn[] = [
    { key: 'index', label: '#', align: 'center' },
    { key: 'desc', label: 'شرح کالا' },
    ...(showCount ? [{ key: 'count', label: 'تعداد', align: 'center' as const }] : []),
    ...(showGross ? [{ key: 'gross', label: 'وزن با ظرف', align: 'end' as const }] : []),
    ...(showTare ? [{ key: 'tare', label: 'وزن ظرف', align: 'end' as const }] : []),
    ...(showNet ? [{ key: 'net', label: 'وزن خالص', align: 'end' as const }] : []),
    { key: 'price', label: 'قیمت واحد', hint: pricePerKg ? 'ریال / کیلو' : 'ریال', align: 'end' },
    { key: 'total', label: 'مبلغ ردیف', hint: 'ریال', align: 'end' },
  ]

  const rows: InvoiceRow[] = items.map((item, index) => ({
    key: item.id,
    cells: [
      <RowIndex key="i" index={index + 1} />,
      <span key="d" className="font-bold text-[#13201c]">
        {item.description}
      </span>,
      ...(showCount
        ? [
            <span key="c" className="tabular-nums">
              {item.count > 0 ? toPersianDigits(item.count) : '—'}
            </span>,
          ]
        : []),
      ...(showGross
        ? [
            <span key="g" className="tabular-nums text-[#42524e]">
              {item.grossWeightG > 0 ? formatKg(item.grossWeightG) : '—'}
            </span>,
          ]
        : []),
      ...(showTare
        ? [
            <span key="t" className="tabular-nums text-[#42524e]">
              {item.tareWeightG > 0 ? formatKg(item.tareWeightG) : '—'}
            </span>,
          ]
        : []),
      ...(showNet
        ? [
            <span key="n" className="font-semibold tabular-nums">
              {item.netWeightG > 0 ? formatKg(item.netWeightG) : '—'}
            </span>,
          ]
        : []),
      <span key="p" className="tabular-nums text-[#42524e]">
        {formatRial(item.unitPrice, { unit: false })}
      </span>,
      <span key="l" className="font-extrabold tabular-nums">
        {formatRial(item.lineTotal, { unit: false })}
      </span>,
    ],
  }))

  const summaryRows: SummaryRow[] = [
    { label: 'جمع بار', value: formatRial(purchase.subtotal, { unit: false }) },
    ...(purchase.expenseTotal > 0
      ? [
          {
            label: isStorage ? 'کرایه و مخارج (به بهای بار اضافه شده)' : 'کرایه و مخارج',
            value: formatRial(purchase.expenseTotal, { unit: false }),
          },
        ]
      : []),
  ]

  const chips = [
    { label: 'نوع خرید', value: purchaseKindLabels[kind], accent: true },
    ...(lot ? [{ label: 'شمارهٔ بار', value: lot.lotNo }] : []),
  ]

  return (
    <InvoiceSheet>
      <InvoiceHeader
        orgName={data.orgName}
        orgPhone={data.orgPhone}
        orgAddress={data.orgAddress}
        eyebrow={purchaseKindLabels[kind]}
        title="فاکتور خرید"
        number={purchase.number}
        date={purchase.date}
        copyLabel={copyLabel}
        voided={purchase.status === 'void'}
      />

      <div className="space-y-5 px-5 pb-6 pt-5 sm:px-9">
        <div className="grid gap-3 sm:grid-cols-2">
          <PartyCard
            label="فروشنده"
            name={data.supplierName}
            phone={data.supplierPhone}
            address={data.supplierAddress}
            tone="brand"
          />
          {isStorage ? (
            <PartyCard
              label="بار سردخانه"
              name={lot?.title ?? 'بار سردخانه'}
              extra={lot ? [{ label: 'شمارهٔ بار', value: lot.lotNo }] : undefined}
              icon={<Boxes className="size-3.5" strokeWidth={1.9} />}
            />
          ) : (
            <PartyCard
              label="مقصد بار"
              name="انبار مجموعه"
              extra={[{ label: 'نوع خرید', value: purchaseKindLabels[kind] }]}
              icon={<Warehouse className="size-3.5" strokeWidth={1.9} />}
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

        <div className="grid items-start gap-4 sm:grid-cols-[1fr_1.05fr]">
          <WordsCard amount={purchase.total} notes={purchase.notes} />
          <SummaryPanel
            title="خلاصهٔ محاسبات"
            rows={summaryRows}
            highlight={formatRial(purchase.total, { unit: false })}
            highlightLabel="جمع کل قابل پرداخت به فروشنده"
          />
        </div>

        <SignatureStrip labels={['مهر و امضای فروشنده', 'مهر و امضای خریدار', 'تاریخ و محل تحویل']} />
      </div>

      <InvoiceFooter text={data.footer} />
    </InvoiceSheet>
  )
}
