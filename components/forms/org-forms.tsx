'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { addMemberAction, createMoneyAccountAction, updateMemberAction, updateOrgSettingsAction } from '@/app/actions/org'
import { ErrorBox, SuccessBox } from '@/components/ui'
import { roleLabels, roles, roundingModeLabels, roundingModes, type Role, type RoundingMode } from '@/lib/domain'

export function OrgSettingsForm({
  org,
}: {
  org: { name: string; phone: string | null; address: string | null; rounding: RoundingMode; printFooter: string }
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [name, setName] = useState(org.name)
  const [phone, setPhone] = useState(org.phone ?? '')
  const [address, setAddress] = useState(org.address ?? '')
  const [rounding, setRounding] = useState<RoundingMode>(org.rounding)
  const [printFooter, setPrintFooter] = useState(org.printFooter)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    startTransition(async () => {
      const result = await updateOrgSettingsAction({ name, phone, address, rounding, printFooter })
      if (!result.ok) return setError(result.error)
      setSuccess('تنظیمات ذخیره شد.')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">نام مجموعه</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required className="field-input" />
        </label>
        <label className="block">
          <span className="field-label">تلفن</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="field-input" dir="ltr" />
        </label>
        <label className="block sm:col-span-2">
          <span className="field-label">آدرس</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} className="field-input" />
        </label>
        <label className="block">
          <span className="field-label">رُند کردن مبلغ صافی</span>
          <select value={rounding} onChange={(e) => setRounding(e.target.value as RoundingMode)} className="field-input">
            {roundingModes.map((m) => (
              <option key={m} value={m}>
                {roundingModeLabels[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">پانویس چاپ صافی</span>
          <input value={printFooter} onChange={(e) => setPrintFooter(e.target.value)} className="field-input" placeholder="مثلاً: با تشکر از اعتماد شما" />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال ذخیره…' : 'ذخیرهٔ تنظیمات'}
      </button>
    </form>
  )
}

export function MemberForm() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('seller')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    startTransition(async () => {
      const result = await addMemberAction({ email: email.trim(), role })
      if (!result.ok) return setError(result.error)
      setSuccess('کاربر به مجموعه اضافه شد.')
      setEmail('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
        <label className="block">
          <span className="field-label">ایمیل کاربر ثبت‌نام‌شده</span>
          <input value={email} onChange={(e) => setEmail(e.target.value)} required type="email" dir="ltr" className="field-input text-left" placeholder="user@example.com" />
        </label>
        <label className="block">
          <span className="field-label">نقش</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="field-input">
            {roles
              .filter((r) => r !== 'owner')
              .map((r) => (
                <option key={r} value={r}>
                  {roleLabels[r]}
                </option>
              ))}
          </select>
        </label>
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? '…' : 'افزودن کاربر'}
        </button>
      </div>
    </form>
  )
}

export function MemberRowActions({
  membershipId,
  role,
  isActive,
  isOwner,
}: {
  membershipId: string
  role: Role
  isActive: boolean
  isOwner: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (isOwner) return <span className="text-[11px] text-[var(--muted-foreground)]">مالک مجموعه</span>

  function update(nextRole: Role, nextActive: boolean) {
    setError(null)
    startTransition(async () => {
      const result = await updateMemberAction({ membershipId, role: nextRole, isActive: nextActive })
      if (!result.ok) return setError(result.error)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {error ? <span className="text-[11px] text-[var(--destructive)]">{error}</span> : null}
      <select
        value={role}
        disabled={pending}
        onChange={(e) => update(e.target.value as Role, isActive)}
        className="h-8 rounded-lg border border-[var(--input)] bg-white px-2 text-xs"
      >
        {roles
          .filter((r) => r !== 'owner')
          .map((r) => (
            <option key={r} value={r}>
              {roleLabels[r]}
            </option>
          ))}
      </select>
      <button
        type="button"
        disabled={pending}
        onClick={() => update(role, !isActive)}
        className={`h-8 rounded-lg px-2.5 text-xs font-medium ${isActive ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}
      >
        {isActive ? 'غیرفعال کردن' : 'فعال کردن'}
      </button>
    </div>
  )
}

export function MoneyAccountForm() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [subtype, setSubtype] = useState<'cash' | 'bank'>('bank')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    startTransition(async () => {
      const result = await createMoneyAccountAction({ name: name.trim(), subtype })
      if (!result.ok) return setError(result.error)
      setSuccess('حساب جدید ساخته شد.')
      setName('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-[160px_1fr_auto] sm:items-end">
        <label className="block">
          <span className="field-label">نوع</span>
          <select value={subtype} onChange={(e) => setSubtype(e.target.value as 'cash' | 'bank')} className="field-input">
            <option value="bank">بانک</option>
            <option value="cash">صندوق</option>
          </select>
        </label>
        <label className="block">
          <span className="field-label">نام حساب</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required className="field-input" placeholder="مثلاً: بانک ملت شعبه بازار" />
        </label>
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? '…' : 'افزودن حساب'}
        </button>
      </div>
    </form>
  )
}
