'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  changeChequeStatusAction,
  createCashEntryAction,
  createLoanAction,
  createSettlementAction,
  createTransferAction,
  payInstallmentAction,
} from '@/app/actions/finance'
import { revokeShareSaleAction, shareSaleAction } from '@/app/actions/sales'
import type { ActionResult } from '@/lib/action-result'
import { ErrorBox, SuccessBox } from '@/components/ui'
import {
  cashEntryKindLabels,
  cashEntryKinds,
  chequeStatusLabels,
  chequeTransitions,
  type CashEntryKind,
  type ChequeDirection,
  type ChequeStatus,
} from '@/lib/domain'
import { addDaysISO, todayISO } from '@/lib/dates'
import { formatRial, parseIntegerInput } from '@/lib/money'

export type AccountOption = { id: string; name: string; subtype: 'cash' | 'bank' }
export type PartyOption = { id: string; name: string; kind: string }

/** امضای مشترک همهٔ اکشن‌های ابطال/برگرداندن (سند معکوس) */
export type VoidAction = (id: string, reason: string) => Promise<ActionResult<undefined>>

function AmountInput({
  label,
  value,
  onChange,
  placeholder = '۰',
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field-input text-left"
        dir="ltr"
        inputMode="numeric"
        placeholder={placeholder}
      />
    </label>
  )
}

function ChequeFields({
  value,
  onChange,
}: {
  value: { chequeNo: string; bankName: string; bankAccount: string; dueDate: string }
  onChange: (v: { chequeNo: string; bankName: string; bankAccount: string; dueDate: string }) => void
}) {
  return (
    <div className="grid gap-3 rounded-xl bg-[var(--muted)] p-3 sm:grid-cols-2">
      <label className="block">
        <span className="field-label">شماره چک</span>
        <input
          value={value.chequeNo}
          onChange={(e) => onChange({ ...value, chequeNo: e.target.value })}
          className="field-input"
          dir="ltr"
        />
      </label>
      <label className="block">
        <span className="field-label">بانک</span>
        <input
          value={value.bankName}
          onChange={(e) => onChange({ ...value, bankName: e.target.value })}
          className="field-input"
          placeholder="مثلاً: بانک ملی"
        />
      </label>
      <label className="block">
        <span className="field-label">شماره حساب / شناسه (اختیاری)</span>
        <input
          value={value.bankAccount}
          onChange={(e) => onChange({ ...value, bankAccount: e.target.value })}
          className="field-input"
          dir="ltr"
        />
      </label>
      <label className="block">
        <span className="field-label">تاریخ سررسید</span>
        <input
          type="date"
          value={value.dueDate}
          onChange={(e) => onChange({ ...value, dueDate: e.target.value })}
          className="field-input"
          dir="ltr"
        />
      </label>
    </div>
  )
}

type ChequeRowUI = {
  key: number
  chequeNo: string
  bankName: string
  bankAccount: string
  dueDate: string
  amount: string
}

function emptyChequeRow(key: number): ChequeRowUI {
  return { key, chequeNo: '', bankName: '', bankAccount: '', dueDate: addDaysISO(todayISO(), 30), amount: '' }
}

/* ────────────────────────── دریافت / پرداخت ────────────────────────── */

/**
 * دریافت/پرداخت برای هر نوع طرف‌حساب (مشتری، فروشنده، شریک، کارمند، متفرقه).
 * دسته‌چک: چند چک با مبالغ جدا که جمعشان مبلغ چک سند می‌شود.
 */
export function SettlementForm({
  parties,
  accounts,
  initialKind = 'receipt',
  initialPartyId = '',
}: {
  parties: PartyOption[]
  accounts: AccountOption[]
  initialKind?: 'receipt' | 'payment'
  initialPartyId?: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [kind, setKind] = useState<'receipt' | 'payment'>(initialKind)
  const [partyId, setPartyId] = useState(initialPartyId)
  const [date, setDate] = useState(todayISO())
  const [cash, setCash] = useState('')
  const [transfer, setTransfer] = useState('')
  const [accountId, setAccountId] = useState(accounts.find((a) => a.subtype === 'bank')?.id ?? '')
  const [description, setDescription] = useState('')
  const [chequeRows, setChequeRows] = useState<ChequeRowUI[]>([])

  const bankAccounts = accounts.filter((a) => a.subtype === 'bank')
  const chequeValue = chequeRows.reduce((sum, row) => sum + (parseIntegerInput(row.amount) ?? 0), 0)

  function updateCheque(key: number, patch: Partial<ChequeRowUI>) {
    setChequeRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    const cashAmount = cash.trim() === '' ? 0 : parseIntegerInput(cash)
    const transferVal = transfer.trim() === '' ? 0 : parseIntegerInput(transfer)
    const rowAmounts = chequeRows.map((row) => parseIntegerInput(row.amount))
    if (cashAmount === null || transferVal === null || rowAmounts.some((v) => v === null)) {
      return setError('مبالغ باید عدد صحیح (ریال) باشند.')
    }
    if (!partyId) return setError('طرف‌حساب را انتخاب کنید.')
    if (chequeRows.some((row, i) => (rowAmounts[i] ?? 0) <= 0)) return setError('مبلغ هر چک باید بزرگ‌تر از صفر باشد.')
    if (chequeRows.some((row) => !row.chequeNo.trim() || !row.bankName.trim())) {
      return setError('شماره و بانک هر چک را وارد کنید.')
    }
    if (cashAmount + chequeValue + transferVal <= 0) return setError('حداقل یک مبلغ را وارد کنید.')

    startTransition(async () => {
      const result = await createSettlementAction({
        kind,
        partyId,
        date,
        cashAmount,
        chequeAmount: chequeValue,
        transferAmount: transferVal,
        accountId: transferVal > 0 ? accountId : null,
        cheques:
          chequeRows.length > 0
            ? chequeRows.map((row, i) => ({
                chequeNo: row.chequeNo.trim(),
                bankName: row.bankName.trim(),
                bankAccount: '',
                dueDate: row.dueDate || date,
                amount: rowAmounts[i] ?? 0,
              }))
            : undefined,
        description,
      })
      if (!result.ok) return setError(result.error)
      setSuccess(`${kind === 'receipt' ? 'دریافت' : 'پرداخت'} شماره ${result.data.number} ثبت شد.`)
      setCash('')
      setTransfer('')
      setDescription('')
      setChequeRows([])
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <ErrorBox message={error} />
      <SuccessBox message={success} />

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--muted)] p-1">
        {(['receipt', 'payment'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`h-10 rounded-lg text-sm font-bold transition ${kind === k ? 'bg-white text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}
          >
            {k === 'receipt' ? 'دریافت' : 'پرداخت'}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">طرف‌حساب</span>
          <select value={partyId} onChange={(e) => setPartyId(e.target.value)} required className="field-input">
            <option value="">انتخاب کنید…</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">تاریخ</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field-input" dir="ltr" />
        </label>
        <AmountInput label="مبلغ نقد (ریال)" value={cash} onChange={setCash} />
        <AmountInput label="کارت به کارت / ساتنا / پایا (ریال)" value={transfer} onChange={setTransfer} />
        {parseIntegerInput(transfer) ? (
          <label className="block">
            <span className="field-label">حساب بانکی</span>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="field-input">
              <option value="">انتخاب کنید…</option>
              {bankAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {/* دسته‌چک */}
      <div className="space-y-3 rounded-xl border border-[var(--border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold">
            چک / دسته‌چک {chequeRows.length > 0 ? `— جمع ${formatRial(chequeValue, { unit: false })} ریال` : ''}
          </span>
          {chequeRows.length < 12 ? (
            <button
              type="button"
              onClick={() => setChequeRows((rows) => [...rows, emptyChequeRow(Date.now() + rows.length)])}
              className="btn-ghost h-8 px-2 text-[11px]"
            >
              ＋ افزودن چک
            </button>
          ) : null}
        </div>
        {chequeRows.map((row) => (
          <div key={row.key} className="space-y-2 rounded-xl bg-[var(--muted)] p-3">
            {/* سررسید داخل ChequeFields است؛ فیلد جداگانهٔ تاریخ تکراری است */}
            <AmountInput
              label="مبلغ این چک (ریال)"
              value={row.amount}
              onChange={(v) => updateCheque(row.key, { amount: v })}
            />
            <ChequeFields value={row} onChange={(v) => updateCheque(row.key, v)} />
            <button
              type="button"
              onClick={() => setChequeRows((rows) => rows.filter((r) => r.key !== row.key))}
              className="text-[11px] text-[var(--destructive)]"
            >
              حذف این چک
            </button>
          </div>
        ))}
      </div>

      <label className="block">
        <span className="field-label">شرح (اختیاری)</span>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="field-input"
          placeholder="مثلاً: تسویهٔ صافی شماره ۱۲"
        />
      </label>

      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? 'در حال ثبت…' : kind === 'receipt' ? 'ثبت دریافت' : 'ثبت پرداخت'}
      </button>
    </form>
  )
}

/* ────────────────────────── انتقال وجه ────────────────────────── */

export function TransferForm({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [fromAccountId, setFrom] = useState(accounts[0]?.id ?? '')
  const [toAccountId, setTo] = useState(accounts[1]?.id ?? '')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [description, setDescription] = useState('')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    const value = parseIntegerInput(amount)
    if (value === null || value <= 0) return setError('مبلغ را درست وارد کنید.')
    if (fromAccountId === toAccountId) return setError('حساب مبدأ و مقصد نباید یکی باشد.')
    startTransition(async () => {
      const result = await createTransferAction({ date, fromAccountId, toAccountId, amount: value, description })
      if (!result.ok) return setError(result.error)
      setSuccess('انتقال وجه ثبت شد.')
      setAmount('')
      setDescription('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">از حساب</span>
          <select value={fromAccountId} onChange={(e) => setFrom(e.target.value)} className="field-input">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">به حساب</span>
          <select value={toAccountId} onChange={(e) => setTo(e.target.value)} className="field-input">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <AmountInput label="مبلغ (ریال)" value={amount} onChange={setAmount} />
        <label className="block">
          <span className="field-label">تاریخ</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field-input" dir="ltr" />
        </label>
      </div>
      <label className="block">
        <span className="field-label">شرح</span>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="field-input"
          placeholder="مثلاً: واریز صندوق به بانک"
        />
      </label>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال ثبت…' : 'ثبت انتقال'}
      </button>
    </form>
  )
}

/* ────────────────────────── رویداد نقدی ────────────────────────── */

export function CashEntryForm({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [kind, setKind] = useState<CashEntryKind>('general_expense')
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    const value = parseIntegerInput(amount)
    if (value === null || value <= 0) return setError('مبلغ را درست وارد کنید.')
    startTransition(async () => {
      const result = await createCashEntryAction({ kind, title: title.trim(), amount: value, date, accountId })
      if (!result.ok) return setError(result.error)
      setSuccess('سند نقدی ثبت شد.')
      setTitle('')
      setAmount('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">نوع</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as CashEntryKind)} className="field-input">
            {cashEntryKinds.map((k) => (
              <option key={k} value={k}>
                {cashEntryKindLabels[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">عنوان</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="field-input"
            placeholder="مثلاً: حقوق آذر ماه"
          />
        </label>
        <AmountInput label="مبلغ (ریال)" value={amount} onChange={setAmount} />
        <label className="block">
          <span className="field-label">تاریخ</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field-input" dir="ltr" />
        </label>
        <label className="block sm:col-span-2">
          <span className="field-label">حساب صندوق / بانک</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="field-input">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال ثبت…' : 'ثبت سند نقدی'}
      </button>
    </form>
  )
}

/* ────────────────────────── تسهیلات ────────────────────────── */

export function LoanForm({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const bankAccounts = accounts.filter((a) => a.subtype === 'bank')
  const [title, setTitle] = useState('')
  const [lender, setLender] = useState('')
  const [principal, setPrincipal] = useState('')
  const [interestTotal, setInterestTotal] = useState('')
  const [installmentCount, setInstallmentCount] = useState('12')
  const [accountId, setAccountId] = useState(bankAccounts[0]?.id ?? '')
  const [date, setDate] = useState(todayISO())
  const [firstDueDate, setFirstDueDate] = useState(addDaysISO(todayISO(), 30))

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    const p = parseIntegerInput(principal)
    const interest = interestTotal.trim() === '' ? 0 : parseIntegerInput(interestTotal)
    const count = parseIntegerInput(installmentCount)
    if (p === null || p <= 0) return setError('مبلغ تسهیلات را درست وارد کنید.')
    if (interest === null) return setError('مبلغ سود را درست وارد کنید.')
    if (count === null || count < 1 || count > 120) return setError('تعداد اقساط باید بین ۱ تا ۱۲۰ باشد.')
    if (!accountId) return setError('حساب بانکی را انتخاب کنید.')

    startTransition(async () => {
      const result = await createLoanAction({
        title: title.trim(),
        lender: lender.trim(),
        principal: p,
        interestTotal: interest,
        installmentCount: count,
        accountId,
        date,
        firstDueDate,
        description: '',
      })
      if (!result.ok) return setError(result.error)
      setSuccess('تسهیلات و جدول اقساط ثبت شد.')
      setTitle('')
      setLender('')
      setPrincipal('')
      setInterestTotal('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">عنوان</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="field-input"
            placeholder="مثلاً: وام سرمایه در گردش"
          />
        </label>
        <label className="block">
          <span className="field-label">بانک / وام‌دهنده</span>
          <input
            value={lender}
            onChange={(e) => setLender(e.target.value)}
            required
            className="field-input"
            placeholder="مثلاً: بانک ملت"
          />
        </label>
        <AmountInput label="مبلغ اصل تسهیلات (ریال)" value={principal} onChange={setPrincipal} />
        <AmountInput label="جمع سود (ریال)" value={interestTotal} onChange={setInterestTotal} />
        <label className="block">
          <span className="field-label">تعداد اقساط</span>
          <input
            value={installmentCount}
            onChange={(e) => setInstallmentCount(e.target.value)}
            className="field-input"
            dir="ltr"
            inputMode="numeric"
          />
        </label>
        <label className="block">
          <span className="field-label">حساب بانکی واریز</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="field-input">
            {bankAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">تاریخ دریافت</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field-input" dir="ltr" />
        </label>
        <label className="block">
          <span className="field-label">سررسید اولین قسط</span>
          <input
            type="date"
            value={firstDueDate}
            onChange={(e) => setFirstDueDate(e.target.value)}
            className="field-input"
            dir="ltr"
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال ثبت…' : 'ثبت تسهیلات'}
      </button>
    </form>
  )
}

export function InstallmentPayForm({ installmentId, amount }: { installmentId: string; amount: number }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [date, setDate] = useState(todayISO())

  function pay() {
    setError(null)
    startTransition(async () => {
      const result = await payInstallmentAction(installmentId, { date, amount })
      if (!result.ok) return setError(result.error)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {error ? <span className="text-[11px] text-[var(--destructive)]">{error}</span> : null}
      <input
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="h-8 rounded-lg border border-[var(--input)] px-2 text-xs"
        dir="ltr"
      />
      <button
        type="button"
        onClick={pay}
        disabled={pending}
        className="h-8 rounded-lg bg-[var(--primary)] px-3 text-xs font-bold text-white disabled:opacity-50"
      >
        {pending ? '…' : `پرداخت ${formatRial(amount, { unit: false })}`}
      </button>
    </div>
  )
}

/* ────────────────────────── عملیات چک ────────────────────────── */

export function ChequeActionForm({
  cheque,
  accounts,
}: {
  cheque: {
    id: string
    direction: ChequeDirection
    status: ChequeStatus
    partyName: string
    amount: number
    chequeNo: string
  }
  accounts: AccountOption[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const nextStatuses = chequeTransitions[cheque.status]
  const [toStatus, setToStatus] = useState<ChequeStatus | ''>(nextStatuses[0] ?? '')
  const [date, setDate] = useState(todayISO())
  const [accountId, setAccountId] = useState(accounts.find((a) => a.subtype === 'bank')?.id ?? '')
  const [note, setNote] = useState('')

  if (nextStatuses.length === 0) {
    return <span className="text-[11px] text-[var(--muted-foreground)]">پایان چرخه</span>
  }

  const needsBank = toStatus === 'cleared' || toStatus === 'cashed' || toStatus === 'paid'

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!toStatus) return
    startTransition(async () => {
      const result = await changeChequeStatusAction(cheque.id, {
        toStatus,
        date,
        accountId: needsBank ? accountId : null,
        note,
      })
      if (!result.ok) return setError(result.error)
      setNote('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center justify-end gap-1.5">
      {error ? <span className="w-full text-left text-[11px] text-[var(--destructive)]">{error}</span> : null}
      <select
        value={toStatus}
        onChange={(e) => setToStatus(e.target.value as ChequeStatus)}
        className="h-8 rounded-lg border border-[var(--input)] bg-white px-2 text-xs"
      >
        {nextStatuses.map((s) => (
          <option key={s} value={s}>
            {chequeStatusLabels[s]}
          </option>
        ))}
      </select>
      {needsBank ? (
        <select
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          className="h-8 rounded-lg border border-[var(--input)] bg-white px-2 text-xs"
        >
          {accounts
            .filter((a) => a.subtype === 'bank')
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
      ) : null}
      <input
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="h-8 rounded-lg border border-[var(--input)] px-2 text-xs"
        dir="ltr"
      />
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="یادداشت"
        className="h-8 w-24 rounded-lg border border-[var(--input)] px-2 text-xs"
      />
      <button
        type="submit"
        disabled={pending}
        className="h-8 rounded-lg bg-[var(--primary)] px-3 text-xs font-bold text-white disabled:opacity-50"
      >
        {pending ? '…' : 'ثبت'}
      </button>
    </form>
  )
}

/* ────────────────────────── ابطال / برگرداندن (سند معکوس) ────────────────────────── */

/**
 * فرم عمومی ابطال و برگرداندن: اکشن مربوطه از صفحه (سرور) داده می‌شود، پس همان فرم
 * برای فروش، خرید، تسویه، انتقال، سند نقدی، تسهیلات، قسط و چک استفاده می‌شود.
 */
export function VoidForm({
  action,
  id,
  label = 'ابطال سند',
  confirmLabel = 'تأیید ابطال',
}: {
  action: VoidAction
  id: string
  label?: string
  confirmLabel?: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-secondary h-9 px-3 text-[11px] text-[var(--destructive)]"
      >
        {label}
      </button>
    )
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      const result = await action(id, reason)
      if (!result.ok) return setError(result.error)
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      {error ? <span className="text-[11px] text-[var(--destructive)]">{error}</span> : null}
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        required
        minLength={3}
        maxLength={255}
        placeholder="دلیل (حداقل ۳ کاراکتر)"
        className="field-input h-9 w-48"
      />
      <button type="submit" disabled={pending} className="btn-danger h-9 px-3 text-[11px]">
        {pending ? '…' : confirmLabel}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="btn-ghost h-9 px-3 text-[11px]">
        انصراف
      </button>
    </form>
  )
}

/* ────────────────────────── اشتراک صافی ────────────────────────── */

export function ShareButton({ saleId, shared }: { saleId: string; shared: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [hasLink, setHasLink] = useState(shared)
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  function generate() {
    setError(null)
    startTransition(async () => {
      const result = await shareSaleAction(saleId)
      if (!result.ok) return setError(result.error)
      setHasLink(true)
      setUrl(`${window.location.origin}/s/${result.data.token}`)
      router.refresh()
    })
  }

  function revoke() {
    setError(null)
    startTransition(async () => {
      const result = await revokeShareSaleAction(saleId)
      if (!result.ok) return setError(result.error)
      setHasLink(false)
      setUrl(null)
      router.refresh()
    })
  }

  async function copy() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('کپی خودکار ممکن نشد؛ لینک را دستی انتخاب کنید.')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {error ? <span className="text-[11px] text-[var(--destructive)]">{error}</span> : null}
      {url ? (
        <>
          <input
            readOnly
            value={url}
            dir="ltr"
            className="field-input h-10 w-64 text-left text-[11px]"
            onFocus={(e) => e.target.select()}
          />
          <button type="button" onClick={copy} className="btn-primary h-10 px-4 text-xs">
            {copied ? 'کپی شد ✓' : 'کپی لینک'}
          </button>
        </>
      ) : null}
      <button type="button" onClick={generate} disabled={pending} className="btn-secondary h-10 px-4 text-xs">
        {pending ? '…' : hasLink ? 'لینک جدید (قبلی باطل می‌شود)' : 'ساخت لینک اشتراک صافی'}
      </button>
      {hasLink ? (
        <button
          type="button"
          onClick={revoke}
          disabled={pending}
          className="btn-ghost h-10 px-3 text-xs text-[var(--destructive)]"
        >
          لغو لینک
        </button>
      ) : null}
    </div>
  )
}
