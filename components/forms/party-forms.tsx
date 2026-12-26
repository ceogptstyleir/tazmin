'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { createPartyAction, updatePartyAction } from '@/app/actions/parties'
import { createProductAction, updateProductAction } from '@/app/actions/parties'
import { ErrorBox, SuccessBox } from '@/components/ui'
import {
  partyKindLabels,
  partyKinds,
  productUnitLabels,
  productUnits,
  type PartyKind,
  type ProductUnit,
} from '@/lib/domain'
import { parseIntegerInput, parsePercentToBps } from '@/lib/money'
import type { PartyInput, ProductInput } from '@/lib/validation/schemas'

type PartyFormProps = {
  party?: {
    id: string
    kind: PartyKind
    name: string
    phone: string | null
    nationalId: string | null
    address: string | null
    note: string | null
  }
  compact?: boolean
  onSuccess?: () => void
  /** ثبت ماندهٔ اولیه یک سند دفتر کل است و به مجوز «ثبت اسناد مالی» نیاز دارد */
  canPostOpeningBalance?: boolean
}

export function PartyForm({ party, compact, onSuccess, canPostOpeningBalance = true }: PartyFormProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [kind, setKind] = useState<PartyKind>(party?.kind ?? 'customer')
  const [name, setName] = useState(party?.name ?? '')
  const [phone, setPhone] = useState(party?.phone ?? '')
  const [nationalId, setNationalId] = useState(party?.nationalId ?? '')
  const [address, setAddress] = useState(party?.address ?? '')
  const [note, setNote] = useState(party?.note ?? '')
  const [opening, setOpening] = useState('')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)

    let openingBalance = 0
    if (!party && opening.trim() !== '') {
      const negative = opening.trim().startsWith('-') || opening.trim().startsWith('−')
      const parsed = parseIntegerInput(opening.replace(/^[-−]/, ''))
      if (parsed === null) {
        setError('ماندهٔ اولیه باید عدد صحیح باشد.')
        return
      }
      openingBalance = negative ? -parsed : parsed
    }

    const input: PartyInput = {
      kind,
      name: name.trim(),
      phone: phone.trim(),
      nationalId: nationalId.trim(),
      address: address.trim(),
      note: note.trim(),
      openingBalance,
    }

    startTransition(async () => {
      const result = party ? await updatePartyAction(party.id, input) : await createPartyAction(input)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setSuccess(party ? 'اطلاعات ذخیره شد.' : 'طرف‌حساب ثبت شد.')
      if (!party) {
        setName('')
        setPhone('')
        setNationalId('')
        setAddress('')
        setNote('')
        setOpening('')
      }
      router.refresh()
      onSuccess?.()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className={compact ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3 sm:grid-cols-2'}>
        <label className="block">
          <span className="field-label">نوع طرف‌حساب</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as PartyKind)} className="field-input">
            {partyKinds.map((k) => (
              <option key={k} value={k}>
                {partyKindLabels[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">نام</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="field-input"
            placeholder="نام مشتری / فروشنده / شریک"
          />
        </label>
        <label className="block">
          <span className="field-label">شماره تماس</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="field-input"
            dir="ltr"
            inputMode="tel"
            placeholder="0912…"
          />
        </label>
        <label className="block">
          <span className="field-label">کد ملی / شناسه</span>
          <input
            value={nationalId}
            onChange={(e) => setNationalId(e.target.value)}
            className="field-input"
            dir="ltr"
            inputMode="numeric"
          />
        </label>
        {!party && canPostOpeningBalance ? (
          <label className="block sm:col-span-2">
            <span className="field-label">ماندهٔ اولیه (ریال)</span>
            <input
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
              className="field-input"
              dir="ltr"
              inputMode="numeric"
              placeholder="۰"
            />
            <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
              مثبت = طرف‌حساب به شما بدهکار است؛ منفی = شما به او بدهکارید. با علامت منفی وارد کنید.
            </span>
          </label>
        ) : null}
        <label className="block sm:col-span-2">
          <span className="field-label">آدرس</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} className="field-input" />
        </label>
        <label className="block sm:col-span-2">
          <span className="field-label">یادداشت</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className="field-input" />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال ذخیره…' : party ? 'ذخیرهٔ تغییرات' : 'ثبت طرف‌حساب'}
      </button>
    </form>
  )
}

type ProductFormProps = {
  product?: {
    id: string
    name: string
    unit: ProductUnit
    defaultCommissionBps: number
    defaultLaborPerKg: number
  }
}

export function ProductForm({ product }: ProductFormProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [name, setName] = useState(product?.name ?? '')
  const [unit, setUnit] = useState<ProductUnit>(product?.unit ?? 'kg')
  const [commission, setCommission] = useState(product ? String(product.defaultCommissionBps / 100) : '')
  const [labor, setLabor] = useState(product ? String(product.defaultLaborPerKg) : '')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    const bps = parsePercentToBps(commission)
    const laborValue = labor.trim() === '' ? 0 : parseIntegerInput(labor)
    if (bps === null) {
      setError('درصد کارمزد نامعتبر است (۰ تا ۱۰۰).')
      return
    }
    if (laborValue === null) {
      setError('دستمزد کارگری باید عدد صحیح (ریال) باشد.')
      return
    }
    const input: ProductInput = { name: name.trim(), unit, defaultCommissionBps: bps, defaultLaborPerKg: laborValue }

    startTransition(async () => {
      const result = product ? await updateProductAction(product.id, input) : await createProductAction(input)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setSuccess(product ? 'کالا به‌روزرسانی شد.' : 'کالا ثبت شد.')
      if (!product) {
        setName('')
        setCommission('')
        setLabor('')
      }
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="field-label">نام کالا</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="field-input"
            placeholder="مثلاً: سیب گلاب"
          />
        </label>
        <label className="block">
          <span className="field-label">واحد</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value as ProductUnit)} className="field-input">
            {productUnits.map((u) => (
              <option key={u} value={u}>
                {productUnitLabels[u]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">کارمزد پیش‌فرض (٪)</span>
          <input
            value={commission}
            onChange={(e) => setCommission(e.target.value)}
            className="field-input"
            dir="ltr"
            inputMode="decimal"
            placeholder="۵"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="field-label">دستمزد کارگری پیش‌فرض هر کیلوگرم (ریال)</span>
          <input
            value={labor}
            onChange={(e) => setLabor(e.target.value)}
            className="field-input"
            dir="ltr"
            inputMode="numeric"
            placeholder="۰"
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال ذخیره…' : product ? 'ذخیرهٔ تغییرات' : 'ثبت کالا'}
      </button>
    </form>
  )
}
