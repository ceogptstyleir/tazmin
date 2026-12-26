'use client'

import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { createPurchaseAction } from '@/app/actions/purchases'
import { ErrorBox, SuccessBox } from '@/components/ui'
import { paymentMethodLabels, paymentMethods, type PaymentMethod } from '@/lib/domain'
import { CalcError, computePurchaseLines } from '@/lib/accounting/sale-calc'
import {
  formatKg,
  formatRial,
  gramsToKgString,
  parseIntegerInput,
  parseKgToGrams,
  parsePercentToBps,
} from '@/lib/money'
import { todayISO } from '@/lib/dates'

type Option = { id: string; name: string }
type ProductOption = Option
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
const emptyItem = (): ItemRow => ({
  key: newKey(),
  productId: '',
  description: '',
  count: '',
  grossKg: '',
  tareKg: '',
  netKg: '',
  unitPrice: '',
})

export function PurchaseForm({
  suppliers,
  products,
  partners,
  accounts,
}: {
  suppliers: Option[]
  products: ProductOption[]
  partners: Option[]
  accounts: AccountOption[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [kind, setKind] = useState<'trade' | 'storage'>('trade')
  const [supplierId, setSupplierId] = useState('')
  const [date, setDate] = useState(todayISO())
  const [lotTitle, setLotTitle] = useState('')
  const [productName, setProductName] = useState('')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState<ItemRow[]>([emptyItem()])
  const [expenses, setExpenses] = useState<ExpenseRow[]>([])
  const [shareRows, setShareRows] = useState<PartnerRow[]>([])

  const bankAccounts = accounts.filter((a) => a.subtype === 'bank')

  function updateItem(key: string, patch: Partial<ItemRow>) {
    setItems((rows) =>
      rows.map((r) => {
        if (r.key !== key) return r
        const next = { ...r, ...patch }
        if ('grossKg' in patch || 'tareKg' in patch) {
          const gross = parseKgToGrams(next.grossKg) ?? 0
          const tare = parseKgToGrams(next.tareKg) ?? 0
          if (gross > 0 && tare <= gross) next.netKg = gramsToKgString(gross - tare)
        }
        return next
      }),
    )
  }

  function updateExpense(key: string, patch: Partial<ExpenseRow>) {
    setExpenses((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  const preview = useMemo(() => {
    try {
      const computed = computePurchaseLines(
        items
          .filter((r) => r.description.trim() !== '' || r.netKg !== '' || r.count !== '')
          .map((r) => ({
            productId: r.productId || null,
            description: r.description.trim() || products.find((p) => p.id === r.productId)?.name || 'بار',
            count: parseIntegerInput(r.count) ?? 0,
            grossWeightG: parseKgToGrams(r.grossKg) ?? 0,
            tareWeightG: parseKgToGrams(r.tareKg) ?? 0,
            netWeightG: parseKgToGrams(r.netKg) ?? 0,
            unitPrice: parseIntegerInput(r.unitPrice) ?? 0,
          })),
      )
      const expenseTotal = expenses.reduce((s, e) => s + (parseIntegerInput(e.amount) ?? 0), 0)
      return { ok: true as const, computed, expenseTotal, total: computed.subtotal + expenseTotal }
    } catch (e) {
      return { ok: false as const, message: e instanceof CalcError ? e.message : 'محاسبه ممکن نشد' }
    }
  }, [items, expenses, products])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (!supplierId) return setError('فروشنده را انتخاب کنید.')
    if (!preview.ok) return setError(preview.message)
    if (kind === 'storage' && lotTitle.trim().length < 2) return setError('نام ماشین / بار را وارد کنید.')
    if (preview.computed.subtotal <= 0) return setError('مبلغ خرید باید بزرگ‌تر از صفر باشد.')

    const payload = {
      kind,
      supplierId,
      date,
      lotTitle,
      productName,
      notes,
      items: items
        .filter((r) => r.description.trim() !== '' || r.netKg !== '' || r.count !== '')
        .map((r) => ({
          productId: r.productId || null,
          description: r.description.trim() || products.find((p) => p.id === r.productId)?.name || 'بار',
          count: parseIntegerInput(r.count) ?? 0,
          grossWeightG: parseKgToGrams(r.grossKg) ?? 0,
          tareWeightG: parseKgToGrams(r.tareKg) ?? 0,
          netWeightG: parseKgToGrams(r.netKg) ?? 0,
          unitPrice: parseIntegerInput(r.unitPrice) ?? 0,
        })),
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
      partners: shareRows
        .filter((p) => p.partnerId)
        .map((p) => ({ partnerId: p.partnerId, shareBps: parsePercentToBps(p.sharePct) ?? 0 })),
    }

    startTransition(async () => {
      const result = await createPurchaseAction(payload)
      if (!result.ok) return setError(result.error)
      setSuccess(`سند خرید شماره ${result.data.number} ثبت شد.`)
      router.push(`/app/purchases/${result.data.id}`)
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4 pb-6">
      <ErrorBox message={error} />
      <SuccessBox message={success} />

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--muted)] p-1">
        {(['trade', 'storage'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`h-10 rounded-lg text-sm font-bold transition ${kind === k ? 'bg-white text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}
          >
            {k === 'trade' ? 'خرید (خرید و فروش)' : 'خرید به سردخانه'}
          </button>
        ))}
      </div>

      <div className="card space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="field-label">فروشنده / بارفرست</span>
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required className="field-input">
              <option value="">انتخاب فروشنده…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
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
          {kind === 'storage' ? (
            <>
              <label className="block">
                <span className="field-label">نام ماشین / بار</span>
                <input
                  value={lotTitle}
                  onChange={(e) => setLotTitle(e.target.value)}
                  className="field-input"
                  placeholder="مثلاً: ماشین ۱۲ الف — پرتقال تامسون"
                />
              </label>
              <label className="block">
                <span className="field-label">نام کالای بار</span>
                <input
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  className="field-input"
                  placeholder="مثلاً: پرتقال"
                />
              </label>
            </>
          ) : null}
        </div>
      </div>

      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">ریز بار خرید</h2>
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
                    onChange={(e) => {
                      const product = products.find((p) => p.id === e.target.value)
                      updateItem(row.key, { productId: e.target.value, description: product?.name ?? row.description })
                    }}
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
                  <span className="field-label">قیمت هر کیلو / هر عدد (ریال)</span>
                  <input
                    value={row.unitPrice}
                    onChange={(e) => updateItem(row.key, { unitPrice: e.target.value })}
                    className="field-input text-left"
                    dir="ltr"
                    inputMode="numeric"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">کرایه و مخارج خرید</h2>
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
          <p className="text-xs text-[var(--muted-foreground)]">
            {kind === 'storage'
              ? 'کرایهٔ حمل به بهای تمام‌شدهٔ بار سردخانه اضافه می‌شود.'
              : 'کرایه یا مخارجی ثبت نشده است.'}
          </p>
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
                      placeholder="مثلاً: کرایهٔ حمل"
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

      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">شراکت موقت در سند خرید</h2>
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
          <p className="text-xs text-[var(--muted-foreground)]">شریکی ثبت نشده است.</p>
        ) : shareRows.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">بدون شریک.</p>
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

      <div className="card space-y-2 p-4 text-sm">
        <h2 className="mb-1 text-sm font-bold">خلاصهٔ خرید</h2>
        {!preview.ok ? (
          <p className="text-xs text-[var(--destructive)]">{preview.message}</p>
        ) : (
          <>
            <div className="flex justify-between">
              <span className="text-xs text-[var(--muted-foreground)]">جمع بار</span>
              <span className="tabular-nums">{formatRial(preview.computed.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-xs text-[var(--muted-foreground)]">کرایه و مخارج</span>
              <span className="tabular-nums">{formatRial(preview.expenseTotal)}</span>
            </div>
            {preview.computed.totalNetWeightG > 0 ? (
              <div className="flex justify-between">
                <span className="text-xs text-[var(--muted-foreground)]">وزن خالص کل</span>
                <span>{formatKg(preview.computed.totalNetWeightG)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-[var(--border)] pt-2 font-bold">
              <span>جمع کل خرید</span>
              <span className="text-base font-extrabold text-[var(--primary)]">{formatRial(preview.total)}</span>
            </div>
          </>
        )}
      </div>

      <label className="block">
        <span className="field-label">یادداشت</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="field-input h-20 py-2" />
      </label>

      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? 'در حال ثبت خرید…' : 'ثبت سند خرید'}
      </button>
    </form>
  )
}
