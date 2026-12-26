'use client'

import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { createSaleAction } from '@/app/actions/sales'
import { ErrorBox, SuccessBox } from '@/components/ui'
import {
  saleModeLabels,
  saleModes,
  saleTypeLabels,
  saleTypes,
  paymentMethodLabels,
  paymentMethods,
  type PaymentMethod,
  type RoundingMode,
  type SaleMode,
  type SaleType,
} from '@/lib/domain'
import { computeCommissionTotals, computeTradeTotals, supplierNetPayable } from '@/lib/accounting/postings'
import { CalcError, computePartnerShares, computeSaleLines } from '@/lib/accounting/sale-calc'
import {
  formatKg,
  formatRial,
  parseIntegerInput,
  parseKgToGrams,
  parsePercentToBps,
  gramsToKgString,
} from '@/lib/money'
import { todayISO } from '@/lib/dates'

type Option = { id: string; name: string }
type ProductOption = Option & { defaultCommissionBps: number; defaultLaborPerKg: number }
type LotOption = { id: string; title: string; remainingWeightG: number; avgCostPerKg: number }

type SaleFormProps = {
  kind: 'commission' | 'trade' | 'storage'
  customers: Option[]
  suppliers: Option[]
  partners: Option[]
  products: ProductOption[]
  lots: LotOption[]
  accounts: AccountOption[]
  rounding: RoundingMode
  /**
   * مجوز «مدیریت بهای تمام‌شده»: بدون آن فیلد بهای تمام‌شده، میانگین بهای بار و سود سند
   * نمایش داده نمی‌شود و بهای دستی کاربر در سرور هم نادیده گرفته می‌شود.
   */
  canManageCosts: boolean
}
type AccountOption = { id: string; name: string; subtype: 'cash' | 'bank' }

type ItemRow = {
  key: string
  productId: string
  description: string
  count: string
  grossKg: string
  tareKg: string
  netKg: string
  unitPrice: string
  commissionPct: string
  laborAmount: string
}

type ExpenseRow = {
  key: string
  title: string
  amount: string
  expenseDate: string
  paymentMethod: PaymentMethod
  accountId: string
  chequeNo: string
  bankName: string
  chequeDueDate: string
}

type PartnerRow = { key: string; partnerId: string; sharePct: string }

const newKey = () => Math.random().toString(36).slice(2, 10)

function emptyItem(): ItemRow {
  return {
    key: newKey(),
    productId: '',
    description: '',
    count: '',
    grossKg: '',
    tareKg: '',
    netKg: '',
    unitPrice: '',
    commissionPct: '',
    laborAmount: '',
  }
}

export function SaleForm({
  kind,
  customers,
  suppliers,
  partners,
  products,
  lots,
  accounts,
  rounding,
  canManageCosts,
}: SaleFormProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [customerId, setCustomerId] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [lotId, setLotId] = useState('')
  const [date, setDate] = useState(todayISO())
  const [saleType, setSaleType] = useState<SaleType>('credit')
  const [mode, setMode] = useState<SaleMode>('net_weight')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState<ItemRow[]>([emptyItem()])
  const [expenses, setExpenses] = useState<ExpenseRow[]>([])
  const [shareRows, setShareRows] = useState<PartnerRow[]>([])
  const [costTotal, setCostTotal] = useState('')

  const bankAccounts = accounts.filter((a) => a.subtype === 'bank')
  const isCommission = kind === 'commission'

  function updateItem(key: string, patch: Partial<ItemRow>) {
    setItems((rows) =>
      rows.map((r) => {
        if (r.key !== key) return r
        const next = { ...r, ...patch }
        // وزن خالص خودکار: وزن با ظرف − وزن ظرف
        if ('grossKg' in patch || 'tareKg' in patch) {
          const gross = parseKgToGrams(next.grossKg) ?? 0
          const tare = parseKgToGrams(next.tareKg) ?? 0
          if (gross > 0 && tare <= gross) next.netKg = gramsToKgString(gross - tare)
        }
        return next
      }),
    )
  }

  function pickProduct(key: string, productId: string) {
    const product = products.find((p) => p.id === productId)
    const row = items.find((r) => r.key === key)
    if (!product || !row) return updateItem(key, { productId })
    const netG = parseKgToGrams(row.netKg) ?? 0
    updateItem(key, {
      productId,
      description: product.name,
      commissionPct: isCommission ? String(product.defaultCommissionBps / 100) : row.commissionPct,
      laborAmount:
        isCommission && product.defaultLaborPerKg > 0 && netG > 0
          ? String(Math.round((product.defaultLaborPerKg * netG) / 1000))
          : row.laborAmount,
    })
  }

  function updateExpense(key: string, patch: Partial<ExpenseRow>) {
    setExpenses((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  const preview = useMemo(() => {
    const rawItems = items
      .filter((r) => r.description.trim() !== '' || r.productId !== '' || r.netKg !== '' || r.count !== '')
      .map((r) => ({
        productId: r.productId || null,
        description: r.description.trim() || products.find((p) => p.id === r.productId)?.name || 'بار',
        count: parseIntegerInput(r.count) ?? 0,
        grossWeightG: parseKgToGrams(r.grossKg) ?? 0,
        tareWeightG: parseKgToGrams(r.tareKg) ?? 0,
        netWeightG: parseKgToGrams(r.netKg) ?? 0,
        unitPrice: parseIntegerInput(r.unitPrice) ?? 0,
        commissionBps: isCommission ? (parsePercentToBps(r.commissionPct) ?? 0) : 0,
        laborAmount: isCommission ? (parseIntegerInput(r.laborAmount) ?? 0) : 0,
      }))

    try {
      const computed = computeSaleLines(kind, mode, rawItems)
      const expenseTotal = isCommission ? expenses.reduce((s, e) => s + (parseIntegerInput(e.amount) ?? 0), 0) : 0

      let roundingDiff = 0
      let netTotal = 0
      let cogs = 0
      let profitBase = 0

      if (isCommission) {
        const t = computeCommissionTotals({
          subtotal: computed.subtotal,
          commissionTotal: computed.commissionTotal,
          laborTotal: computed.laborTotal,
          expenseTotal,
          roundingMode: rounding,
        })
        roundingDiff = t.rounding
        netTotal = t.netTotal
        profitBase = computed.commissionTotal + computed.laborTotal
      } else {
        const t = computeTradeTotals({ subtotal: computed.subtotal, roundingMode: rounding })
        roundingDiff = t.rounding
        netTotal = t.netTotal
        if (kind === 'trade') {
          cogs = canManageCosts ? (parseIntegerInput(costTotal) ?? 0) : 0
        } else {
          const lot = lots.find((l) => l.id === lotId)
          if (lot) {
            cogs = Math.round((lot.avgCostPerKg * computed.totalNetWeightG) / 1000)
          }
        }
        profitBase = Math.max(0, computed.subtotal - cogs)
      }

      const partnerShares = computePartnerShares(
        profitBase,
        shareRows
          .filter((p) => p.partnerId)
          .map((p) => ({ partnerId: p.partnerId, shareBps: parsePercentToBps(p.sharePct) ?? 0 })),
      )

      return {
        ok: true as const,
        computed,
        expenseTotal,
        roundingDiff,
        netTotal,
        cogs,
        profitBase,
        partnerShares,
        supplierNet: isCommission
          ? supplierNetPayable({
              subtotal: computed.subtotal,
              commissionTotal: computed.commissionTotal,
              laborTotal: computed.laborTotal,
              expenseTotal,
            })
          : 0,
      }
    } catch (e) {
      return { ok: false as const, message: e instanceof CalcError ? e.message : 'محاسبه ممکن نشد' }
    }
  }, [items, expenses, shareRows, kind, mode, rounding, isCommission, costTotal, lots, lotId, products, canManageCosts])

  const selectedLot = lots.find((l) => l.id === lotId)
  const overLot =
    selectedLot && preview.ok && kind === 'storage' && preview.computed.totalNetWeightG > selectedLot.remainingWeightG

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (!customerId) return setError('مشتری را انتخاب کنید.')
    if (isCommission && !supplierId) return setError('فروشندهٔ بار را انتخاب کنید.')
    if (kind === 'storage' && !lotId) return setError('بار سردخانه را انتخاب کنید.')
    if (!preview.ok) return setError(preview.message)
    if (overLot) return setError('وزن فروش از وزن باقیماندهٔ بار سردخانه بیشتر است.')
    if (preview.netTotal <= 0) return setError('مبلغ سند باید بزرگ‌تر از صفر باشد.')

    const validItems = items.filter(
      (r) => r.description.trim() !== '' || r.productId !== '' || r.netKg !== '' || r.count !== '',
    )
    const base = {
      customerId,
      date,
      saleType,
      mode,
      notes,
      items: validItems.map((r) => ({
        productId: r.productId || null,
        description: r.description.trim() || products.find((p) => p.id === r.productId)?.name || 'بار',
        count: parseIntegerInput(r.count) ?? 0,
        grossWeightG: parseKgToGrams(r.grossKg) ?? 0,
        tareWeightG: parseKgToGrams(r.tareKg) ?? 0,
        netWeightG: parseKgToGrams(r.netKg) ?? 0,
        unitPrice: parseIntegerInput(r.unitPrice) ?? 0,
        commissionBps: isCommission ? (parsePercentToBps(r.commissionPct) ?? 0) : 0,
        laborAmount: isCommission ? (parseIntegerInput(r.laborAmount) ?? 0) : 0,
      })),
      partners: shareRows
        .filter((p) => p.partnerId)
        .map((p) => ({ partnerId: p.partnerId, shareBps: parsePercentToBps(p.sharePct) ?? 0 })),
    }

    const payload =
      kind === 'commission'
        ? {
            ...base,
            kind: 'commission' as const,
            supplierId,
            expenses: expenses.map((ex) => ({
              title: ex.title.trim(),
              amount: parseIntegerInput(ex.amount) ?? 0,
              expenseDate: ex.expenseDate || date,
              paymentMethod: ex.paymentMethod,
              accountId: ex.paymentMethod === 'bank' ? ex.accountId || null : null,
              cheque:
                ex.paymentMethod === 'cheque'
                  ? {
                      chequeNo: ex.chequeNo.trim(),
                      bankName: ex.bankName.trim(),
                      bankAccount: '',
                      dueDate: ex.chequeDueDate || date,
                    }
                  : null,
            })),
          }
        : kind === 'trade'
          ? { ...base, kind: 'trade' as const, costTotal: canManageCosts ? (parseIntegerInput(costTotal) ?? 0) : 0 }
          : { ...base, kind: 'storage' as const, lotId }

    startTransition(async () => {
      const result = await createSaleAction(payload)
      if (!result.ok) return setError(result.error)
      setSuccess(`سند فروش شماره ${result.data.number} ثبت شد.`)
      router.push(`/app/sales/${result.data.id}`)
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4 pb-6">
      <ErrorBox message={error} />
      <SuccessBox message={success} />

      {/* اطلاعات سند */}
      <div className="card space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="field-label">مشتری</span>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} required className="field-input">
              <option value="">انتخاب مشتری…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          {isCommission ? (
            <label className="block">
              <span className="field-label">فروشندهٔ بار (صاحب بار)</span>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                required
                className="field-input"
              >
                <option value="">انتخاب فروشنده…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {kind === 'storage' ? (
            <label className="block">
              <span className="field-label">بار سردخانه</span>
              <select value={lotId} onChange={(e) => setLotId(e.target.value)} required className="field-input">
                <option value="">انتخاب بار…</option>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title} — مانده {formatKg(l.remainingWeightG)}
                    {canManageCosts ? ` — میانگین بهای تمام‌شده ${formatRial(l.avgCostPerKg)}/کیلو` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="block">
            <span className="field-label">تاریخ</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="field-input"
              dir="ltr"
            />
          </label>

          <label className="block">
            <span className="field-label">نوع فروش</span>
            <select value={saleType} onChange={(e) => setSaleType(e.target.value as SaleType)} className="field-input">
              {saleTypes.map((t) => (
                <option key={t} value={t}>
                  {saleTypeLabels[t]}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="field-label">نحوهٔ فروش</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as SaleMode)} className="field-input">
              {saleModes.map((m) => (
                <option key={m} value={m}>
                  {saleModeLabels[m]}
                </option>
              ))}
            </select>
          </label>

          {kind === 'trade' && canManageCosts ? (
            <label className="block">
              <span className="field-label">بهای تمام‌شدهٔ کل بار (ریال)</span>
              <input
                value={costTotal}
                onChange={(e) => setCostTotal(e.target.value)}
                className="field-input"
                dir="ltr"
                inputMode="numeric"
                placeholder="۰"
              />
            </label>
          ) : null}
        </div>
        {mode === 'count' ? (
          <p className="text-[11px] text-[var(--muted-foreground)]">در حالت «تعداد»، قیمت واحد به ازای هر عدد است.</p>
        ) : (
          <p className="text-[11px] text-[var(--muted-foreground)]">
            قیمت واحد به ازای هر کیلوگرم است؛ وزن‌ها را به کیلوگرم وارد کنید (مثلاً ۱۲٫۵).
          </p>
        )}
        {saleType === 'cash' ? (
          <p className="rounded-lg bg-[var(--muted)] px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
            فروش نقدی: مبلغ سند در همان لحظه به‌عنوان دریافت نقدی ثبت می‌شود (بدهکار حساب «صندوق» پیش‌فرض، بستانکار حساب
            مشتری) و ماندهٔ مشتری کاهش می‌یابد. اگر مشتری بابت این بار چک یا واریز بانکی می‌دهد، سند را «نسیه» ثبت کنید و
            دریافت را از بخش امور مالی ثبت نمایید.
          </p>
        ) : null}
      </div>

      {/* ردیف‌های بار */}
      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">ریز بار</h2>
          <button
            type="button"
            onClick={() => setItems((r) => [...r, emptyItem()])}
            className="btn-secondary h-9 px-3 text-xs"
          >
            ＋ ردیف جدید
          </button>
        </div>
        <div className="space-y-3">
          {items.map((row, index) => (
            <div key={row.key} className="rounded-xl border border-[var(--border)] p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--muted-foreground)]">ردیف {index + 1}</span>
                {items.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setItems((rows) => rows.filter((r) => r.key !== row.key))}
                    className="text-[11px] text-[var(--destructive)]"
                  >
                    حذف ردیف
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="block col-span-2">
                  <span className="field-label">کالا (اختیاری)</span>
                  <select
                    value={row.productId}
                    onChange={(e) => pickProduct(row.key, e.target.value)}
                    className="field-input"
                  >
                    <option value="">— بدون کالای ثبت‌شده —</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block col-span-2">
                  <span className="field-label">شرح</span>
                  <input
                    value={row.description}
                    onChange={(e) => updateItem(row.key, { description: e.target.value })}
                    className="field-input"
                    placeholder="مثلاً: سیب گلاب درجه یک"
                  />
                </label>
                <label className="block">
                  <span className="field-label">تعداد / ظرف</span>
                  <input
                    value={row.count}
                    onChange={(e) => updateItem(row.key, { count: e.target.value })}
                    className="field-input text-left"
                    dir="ltr"
                    inputMode="numeric"
                  />
                </label>
                <label className="block">
                  <span className="field-label">وزن با ظرف (کیلو)</span>
                  <input
                    value={row.grossKg}
                    onChange={(e) => updateItem(row.key, { grossKg: e.target.value })}
                    className="field-input text-left"
                    dir="ltr"
                    inputMode="decimal"
                  />
                </label>
                <label className="block">
                  <span className="field-label">وزن ظرف (کیلو)</span>
                  <input
                    value={row.tareKg}
                    onChange={(e) => updateItem(row.key, { tareKg: e.target.value })}
                    className="field-input text-left"
                    dir="ltr"
                    inputMode="decimal"
                  />
                </label>
                <label className="block">
                  <span className="field-label">وزن خالص (کیلو)</span>
                  <input
                    value={row.netKg}
                    onChange={(e) => updateItem(row.key, { netKg: e.target.value })}
                    className="field-input text-left"
                    dir="ltr"
                    inputMode="decimal"
                  />
                </label>
                <label className="block">
                  <span className="field-label">{mode === 'count' ? 'قیمت هر عدد (ریال)' : 'قیمت هر کیلو (ریال)'}</span>
                  <input
                    value={row.unitPrice}
                    onChange={(e) => updateItem(row.key, { unitPrice: e.target.value })}
                    className="field-input text-left"
                    dir="ltr"
                    inputMode="numeric"
                  />
                </label>
                {isCommission ? (
                  <>
                    <label className="block">
                      <span className="field-label">کارمزد (٪)</span>
                      <input
                        value={row.commissionPct}
                        onChange={(e) => updateItem(row.key, { commissionPct: e.target.value })}
                        className="field-input text-left"
                        dir="ltr"
                        inputMode="decimal"
                        placeholder="۰"
                      />
                    </label>
                    <label className="block">
                      <span className="field-label">کارگری (ریال)</span>
                      <input
                        value={row.laborAmount}
                        onChange={(e) => updateItem(row.key, { laborAmount: e.target.value })}
                        className="field-input text-left"
                        dir="ltr"
                        inputMode="numeric"
                        placeholder="۰"
                      />
                    </label>
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* کرایه و مخارج */}
      {isCommission ? (
        <div className="card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold">کرایه و مخارج</h2>
            <button
              type="button"
              onClick={() =>
                setExpenses((rows) => [
                  ...rows,
                  {
                    key: newKey(),
                    title: '',
                    amount: '',
                    expenseDate: date,
                    paymentMethod: 'cash',
                    accountId: bankAccounts[0]?.id ?? '',
                    chequeNo: '',
                    bankName: '',
                    chequeDueDate: date,
                  },
                ])
              }
              className="btn-secondary h-9 px-3 text-xs"
            >
              ＋ هزینهٔ جدید
            </button>
          </div>
          {expenses.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)]">کرایه یا مخارجی ثبت نشده است.</p>
          ) : (
            <div className="space-y-3">
              {expenses.map((ex) => (
                <div key={ex.key} className="rounded-xl border border-[var(--border)] p-3">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="block col-span-2">
                      <span className="field-label">عنوان</span>
                      <input
                        value={ex.title}
                        onChange={(e) => updateExpense(ex.key, { title: e.target.value })}
                        className="field-input"
                        placeholder="مثلاً: کرایه تا میدان"
                      />
                    </label>
                    <label className="block">
                      <span className="field-label">مبلغ (ریال)</span>
                      <input
                        value={ex.amount}
                        onChange={(e) => updateExpense(ex.key, { amount: e.target.value })}
                        className="field-input text-left"
                        dir="ltr"
                        inputMode="numeric"
                      />
                    </label>
                    <label className="block">
                      <span className="field-label">تاریخ</span>
                      <input
                        type="date"
                        value={ex.expenseDate}
                        onChange={(e) => updateExpense(ex.key, { expenseDate: e.target.value })}
                        className="field-input"
                        dir="ltr"
                      />
                    </label>
                    <label className="block">
                      <span className="field-label">نحوهٔ پرداخت</span>
                      <select
                        value={ex.paymentMethod}
                        onChange={(e) => updateExpense(ex.key, { paymentMethod: e.target.value as PaymentMethod })}
                        className="field-input"
                      >
                        {paymentMethods.map((m) => (
                          <option key={m} value={m}>
                            {paymentMethodLabels[m]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {ex.paymentMethod === 'bank' ? (
                      <label className="block">
                        <span className="field-label">حساب بانکی</span>
                        <select
                          value={ex.accountId}
                          onChange={(e) => updateExpense(ex.key, { accountId: e.target.value })}
                          className="field-input"
                        >
                          {bankAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </div>
                  {ex.paymentMethod === 'cheque' ? (
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <input
                        value={ex.chequeNo}
                        onChange={(e) => updateExpense(ex.key, { chequeNo: e.target.value })}
                        className="field-input"
                        dir="ltr"
                        placeholder="شماره چک"
                      />
                      <input
                        value={ex.bankName}
                        onChange={(e) => updateExpense(ex.key, { bankName: e.target.value })}
                        className="field-input"
                        placeholder="بانک"
                      />
                      <input
                        type="date"
                        value={ex.chequeDueDate}
                        onChange={(e) => updateExpense(ex.key, { chequeDueDate: e.target.value })}
                        className="field-input"
                        dir="ltr"
                      />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setExpenses((rows) => rows.filter((r) => r.key !== ex.key))}
                    className="mt-2 text-[11px] text-[var(--destructive)]"
                  >
                    حذف هزینه
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* شرکای موقت */}
      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">شراکت موقت در این سند</h2>
          <button
            type="button"
            onClick={() => setShareRows((rows) => [...rows, { key: newKey(), partnerId: '', sharePct: '' }])}
            className="btn-secondary h-9 px-3 text-xs"
            disabled={partners.length === 0}
          >
            ＋ شریک
          </button>
        </div>
        {partners.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">
            شریکی ثبت نشده است. از بخش طرف‌حساب‌ها شریک اضافه کنید.
          </p>
        ) : shareRows.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">بدون شریک — کل سود سند برای مجموعه است.</p>
        ) : (
          <div className="space-y-2">
            {shareRows.map((p) => (
              <div key={p.key} className="flex items-center gap-2">
                <select
                  value={p.partnerId}
                  onChange={(e) =>
                    setShareRows((rows) => rows.map((r) => (r.key === p.key ? { ...r, partnerId: e.target.value } : r)))
                  }
                  className="field-input flex-1"
                >
                  <option value="">انتخاب شریک…</option>
                  {partners.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
                <input
                  value={p.sharePct}
                  onChange={(e) =>
                    setShareRows((rows) => rows.map((r) => (r.key === p.key ? { ...r, sharePct: e.target.value } : r)))
                  }
                  className="field-input w-24 text-left"
                  dir="ltr"
                  inputMode="decimal"
                  placeholder="سهم ٪"
                />
                <button
                  type="button"
                  onClick={() => setShareRows((rows) => rows.filter((r) => r.key !== p.key))}
                  className="text-xs text-[var(--destructive)]"
                >
                  حذف
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* خلاصه */}
      <div className="card space-y-2 p-4 text-sm">
        <h2 className="mb-1 text-sm font-bold">خلاصهٔ سند</h2>
        {!preview.ok ? (
          <p className="text-xs text-[var(--danger,#c62828)]">{preview.message}</p>
        ) : (
          <>
            <Row label="جمع فروش بار" value={formatRial(preview.computed.subtotal)} />
            {isCommission ? (
              <>
                <Row label="کارمزد" value={formatRial(preview.computed.commissionTotal)} />
                <Row label="دستمزد کارگری" value={formatRial(preview.computed.laborTotal)} />
                <Row label="کرایه و مخارج" value={formatRial(preview.expenseTotal)} />
                <Row label="مبلغ صافی (سهم فروشنده)" value={formatRial(preview.supplierNet)} strong />
              </>
            ) : canManageCosts ? (
              <>
                <Row label="بهای تمام‌شده" value={formatRial(preview.cogs)} />
                <Row label="سود سند" value={formatRial(preview.profitBase)} />
              </>
            ) : null}
            {preview.roundingDiff !== 0 ? <Row label="اختلاف رُند" value={formatRial(preview.roundingDiff)} /> : null}
            <div className="mt-2 flex items-center justify-between border-t border-[var(--border)] pt-2">
              <span className="font-bold">{isCommission ? 'مبلغ قابل دریافت از مشتری' : 'مبلغ کل فروش'}</span>
              <span className="text-base font-extrabold text-[var(--primary)]">{formatRial(preview.netTotal)}</span>
            </div>
            {preview.computed.totalNetWeightG > 0 ? (
              <p className="text-[11px] text-[var(--muted-foreground)]">
                وزن خالص کل: {formatKg(preview.computed.totalNetWeightG)}
              </p>
            ) : null}
            {overLot ? (
              <p className="text-[11px] text-[var(--destructive)]">وزن فروش از وزن باقیماندهٔ بار سردخانه بیشتر است.</p>
            ) : null}
            {preview.partnerShares.length > 0 ? (
              <p className="text-[11px] text-[var(--muted-foreground)]">
                {isCommission || canManageCosts
                  ? `سهم شرکا: ${preview.partnerShares.reduce((s, p) => s + p.shareAmount, 0).toLocaleString('fa-IR')} ریال`
                  : `سهم ${preview.partnerShares.length} شریک پس از ثبت، بر پایهٔ بهای تمام‌شدهٔ بار محاسبه و ثبت می‌شود.`}
              </p>
            ) : null}
          </>
        )}
      </div>

      <label className="block">
        <span className="field-label">یادداشت</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="field-input h-20 py-2" />
      </label>

      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? 'در حال ثبت سند…' : 'ثبت سند فروش'}
      </button>
    </form>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-[var(--muted-foreground)]">{label}</span>
      <span className={`tabular-nums ${strong ? 'font-bold' : ''}`}>{value}</span>
    </div>
  )
}
