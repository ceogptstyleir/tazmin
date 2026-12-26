'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  createMoneyAccountAction,
  inviteMemberAction,
  revokeInvitationAction,
  setPeriodLockAction,
  transferOwnershipAction,
  updateMemberAction,
  updateOrgSettingsAction,
} from '@/app/actions/org'
import {
  changePasswordAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  switchOrgAction,
} from '@/app/actions/auth'
import { ErrorBox, SuccessBox } from '@/components/ui'
import {
  invitableRoles,
  roleLabels,
  roundingModeLabels,
  roundingModes,
  type InvitableRole,
  type Role,
  type RoundingMode,
} from '@/lib/domain'
import { formatJalali, formatJalaliDateTime, todayISO } from '@/lib/dates'

/* ────────────────────────── تنظیمات مجموعه ────────────────────────── */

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
          <select
            value={rounding}
            onChange={(e) => setRounding(e.target.value as RoundingMode)}
            className="field-input"
          >
            {roundingModes.map((m) => (
              <option key={m} value={m}>
                {roundingModeLabels[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">پانویس چاپ فاکتور</span>
          <input
            value={printFooter}
            onChange={(e) => setPrintFooter(e.target.value)}
            className="field-input"
            placeholder="مثلاً: با تشکر از اعتماد شما"
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال ذخیره…' : 'ذخیرهٔ تنظیمات'}
      </button>
    </form>
  )
}

/**
 * قفل دورهٔ مالی: اسنادی با تاریخِ قبل از این تاریخ دیگر ثبت یا ابطال نمی‌شوند
 * (در دفتر کل بررسی می‌شود). با خالی گذاشتن فیلد، قفل برداشته می‌شود.
 */
export function PeriodLockForm({ closedBefore }: { closedBefore: string | null }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [value, setValue] = useState(closedBefore ?? '')
  const today = todayISO()
  const unlocking = Boolean(closedBefore) && value === ''

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (value && value >= today) {
      setError('تاریخ قفل باید قبل از امروز باشد؛ روزهای آینده هنوز بسته نمی‌شوند.')
      return
    }
    if (
      unlocking &&
      !window.confirm('قفل دوره برداشته می‌شود و اسناد دوره‌های بسته‌شده دوباره قابل ثبت/ابطال می‌شوند. ادامه می‌دهید؟')
    ) {
      return
    }
    startTransition(async () => {
      const result = await setPeriodLockAction({ closedBefore: value || null })
      if (!result.ok) return setError(result.error)
      setSuccess(value ? `دورهٔ تا ${formatJalali(value)} بسته شد.` : 'قفل دوره برداشته شد.')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block">
          <span className="field-label">اسناد تا این تاریخ بسته باشد (اختیاری)</span>
          <input
            type="date"
            value={value}
            max={today}
            onChange={(e) => setValue(e.target.value)}
            className="field-input"
            dir="ltr"
          />
          <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
            {value
              ? `تا پایان ${formatJalali(value)} (شمسی) هیچ سند جدید یا ابطالی با تاریخِ قبل از آن ثبت نمی‌شود.`
              : 'بدون قفل؛ تاریخ وارد کنید تا دوره‌های قبل بسته شوند.'}
          </span>
        </label>
        <button type="submit" disabled={pending} className={unlocking ? 'btn-secondary' : 'btn-primary'}>
          {pending ? 'در حال ذخیره…' : unlocking ? 'برداشتن قفل' : 'بستن دوره'}
        </button>
      </div>
    </form>
  )
}

/* ────────────────────────── کاربران و دعوت‌ها ────────────────────────── */

type InviteOutcome = { mode: 'added'; email: string } | { mode: 'invited'; email: string; link: string }

/** دعوت کاربر: اگر ثبت‌نام کرده باشد مستقیماً عضو می‌شود؛ وگرنه لینک دعوت ساخته می‌شود */
export function InviteForm({ appUrl }: { appUrl: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InvitableRole>('seller')
  const [outcome, setOutcome] = useState<InviteOutcome | null>(null)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setOutcome(null)
    startTransition(async () => {
      const result = await inviteMemberAction({ email: email.trim(), role })
      if (!result.ok) return setError(result.error)
      const data = result.data
      setOutcome(
        data.mode === 'added'
          ? { mode: 'added', email: email.trim() }
          : { mode: 'invited', email: data.email, link: `${appUrl}/register?invite=${encodeURIComponent(data.token)}` },
      )
      setEmail('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      {outcome ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/50 p-3 text-xs">
          {outcome.mode === 'added' ? (
            <p>
              <span className="font-bold">{outcome.email}</span> قبلاً ثبت‌نام کرده بود و مستقیماً به مجموعه اضافه شد.
            </p>
          ) : (
            <>
              <p className="font-bold">
                لینک دعوت ساخته شد — این لینک فقط همین یک بار نمایش داده می‌شود و ۷ روز اعتبار دارد.
              </p>
              <p className="mt-1 text-[var(--muted-foreground)]">
                آن را برای <span dir="ltr">{outcome.email}</span> بفرستید. کاربر با همین ایمیل ثبت‌نام می‌کند و عضو
                می‌شود.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  readOnly
                  value={outcome.link}
                  dir="ltr"
                  className="field-input flex-1 text-left text-[11px]"
                  onFocus={(e) => e.target.select()}
                />
                <CopyButton text={outcome.link} />
              </div>
            </>
          )}
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
        <label className="block">
          <span className="field-label">ایمیل کاربر</span>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            type="email"
            dir="ltr"
            className="field-input text-left"
            placeholder="user@example.com"
          />
        </label>
        <label className="block">
          <span className="field-label">نقش</span>
          <select value={role} onChange={(e) => setRole(e.target.value as InvitableRole)} className="field-input">
            {invitableRoles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? '…' : 'دعوت کاربر'}
        </button>
      </div>
    </form>
  )
}

export function RevokeInvitationButton({ invitationId }: { invitationId: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-col items-end gap-1">
      {error ? <span className="text-[11px] text-[var(--destructive)]">{error}</span> : null}
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null)
          startTransition(async () => {
            const result = await revokeInvitationAction(invitationId)
            if (!result.ok) return setError(result.error)
            router.refresh()
          })
        }}
        className="h-8 rounded-lg bg-red-50 px-2.5 text-xs font-medium text-red-700"
      >
        لغو دعوت
      </button>
    </div>
  )
}

export function MemberRowActions({
  membershipId,
  role,
  isActive,
  isSelf,
  isOwner,
}: {
  membershipId: string
  role: Role
  isActive: boolean
  isSelf: boolean
  isOwner: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (isOwner)
    return <span className="text-[11px] text-[var(--muted-foreground)]">مالک مجموعه — از «انتقال مالکیت»</span>

  function update(nextRole: InvitableRole, nextActive: boolean) {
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
        onChange={(e) => update(e.target.value as InvitableRole, isActive)}
        className="h-8 rounded-lg border border-[var(--input)] bg-white px-2 text-xs"
      >
        {invitableRoles.map((r) => (
          <option key={r} value={r}>
            {roleLabels[r]}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={pending || isSelf}
        title={isSelf ? 'عضویت خودتان را نمی‌توانید غیرفعال کنید' : undefined}
        onClick={() => {
          if (window.confirm('دسترسی این کاربر به مجموعه قطع می‌شود. ادامه می‌دهید؟'))
            update(role as InvitableRole, !isActive)
        }}
        className={`h-8 rounded-lg px-2.5 text-xs font-medium ${isActive ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'} disabled:opacity-40`}
      >
        {isActive ? 'غیرفعال کردن' : 'فعال کردن'}
      </button>
    </div>
  )
}

/** واگذاری مالکیت — فقط مالک فعلی؛ مالک قبلی «مدیر» می‌شود */
export function TransferOwnershipForm({
  candidates,
}: {
  candidates: { membershipId: string; name: string; email: string; role: Role }[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [targetId, setTargetId] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const target = candidates.find((c) => c.membershipId === targetId)

  if (candidates.length === 0) {
    return (
      <p className="text-xs text-[var(--muted-foreground)]">
        برای واگذاری مالکیت، ابتدا یک عضو فعال دیگر به مجموعه اضافه کنید.
      </p>
    )
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    startTransition(async () => {
      const result = await transferOwnershipAction({ membershipId: targetId })
      if (!result.ok) return setError(result.error)
      setSuccess('مالکیت منتقل شد؛ نقش شما اکنون «مدیر» است.')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <label className="block">
        <span className="field-label">مالک جدید</span>
        <select value={targetId} onChange={(e) => setTargetId(e.target.value)} required className="field-input">
          <option value="">انتخاب عضو…</option>
          {candidates.map((c) => (
            <option key={c.membershipId} value={c.membershipId}>
              {c.name} ({c.email}) — {roleLabels[c.role]}
            </option>
          ))}
        </select>
      </label>
      {target ? (
        <label className="block">
          <span className="field-label">
            برای تأیید بنویسید: <span dir="ltr">انتقال</span>
          </span>
          <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="field-input" />
        </label>
      ) : null}
      <p className="text-[11px] leading-5 text-[var(--muted-foreground)]">
        پس از انتقال، مالک قبلی «مدیر» می‌شود و می‌تواند بعداً عضویت خودش را غیرفعال کند. این عملیات در رویدادنگار ثبت
        می‌شود.
      </p>
      <button type="submit" disabled={pending || !target || confirmText !== 'انتقال'} className="btn-primary">
        {pending ? '…' : 'انتقال مالکیت'}
      </button>
    </form>
  )
}

/* ────────────────────────── صندوق‌ها و بانک‌ها ────────────────────────── */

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
          <select
            value={subtype}
            onChange={(e) => setSubtype(e.target.value as 'cash' | 'bank')}
            className="field-input"
          >
            <option value="bank">بانک</option>
            <option value="cash">صندوق</option>
          </select>
        </label>
        <label className="block">
          <span className="field-label">نام حساب</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="field-input"
            placeholder="مثلاً: بانک ملت شعبه بازار"
          />
        </label>
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? '…' : 'افزودن حساب'}
        </button>
      </div>
    </form>
  )
}

/* ────────────────────────── امنیت حساب ────────────────────────── */

export function ChangePasswordForm() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (newPassword !== confirmPassword) {
      setError('تکرار رمز جدید با آن یکسان نیست.')
      return
    }
    startTransition(async () => {
      const result = await changePasswordAction({ currentPassword, newPassword })
      if (!result.ok) return setError(result.error)
      setSuccess('رمز عبور تغییر کرد و سایر نشست‌ها پایان یافتند.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3" autoComplete="off">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="field-label">رمز فعلی</span>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="field-input"
            dir="ltr"
          />
        </label>
        <label className="block">
          <span className="field-label">رمز جدید (حداقل ۱۰ کاراکتر، حرف و عدد)</span>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            autoComplete="new-password"
            minLength={10}
            className="field-input"
            dir="ltr"
          />
        </label>
        <label className="block">
          <span className="field-label">تکرار رمز جدید</span>
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            autoComplete="new-password"
            className="field-input"
            dir="ltr"
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? 'در حال تغییر…' : 'تغییر رمز عبور'}
      </button>
    </form>
  )
}

export type SessionView = {
  id: string
  createdAt: string
  expiresAt: string
  ipAddress: string | null
  userAgent: string | null
  current: boolean
}

function describeDevice(ua: string | null): string {
  if (!ua) return 'دستگاه ناشناخته'
  const os = /Windows/i.test(ua)
    ? 'ویندوز'
    : /Android/i.test(ua)
      ? 'اندروید'
      : /iPhone|iPad|iPod/i.test(ua)
        ? 'آیفون / آیپد'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'مک'
          : /Linux/i.test(ua)
            ? 'لینوکس'
            : ''
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : ''
  return [browser, os].filter(Boolean).join(' · ') || 'دستگاه ناشناخته'
}

/**
 * IP خوانا برای نمایش: IPv6 به شکل کوتاه (::) برمی‌گردد و آدرس نامشخص (:: یا 0.0.0.0)
 * که یعنی IP واقعی ثبت نشده، نمایش داده نمی‌شود.
 */
function formatIpAddress(ip: string | null): string | null {
  if (!ip) return null
  const groups = ip.split(':')
  if (groups.length !== 8) return ip === '0.0.0.0' ? null : ip
  const values = groups.map((group) => group.replace(/^0+(?=.)/, ''))
  if (values.every((value) => value === '0')) return null
  let bestStart = -1
  let bestLength = 0
  let runStart = -1
  values.forEach((value, index) => {
    if (value !== '0') return (runStart = -1)
    if (runStart < 0) runStart = index
    const length = index - runStart + 1
    if (length > bestLength) {
      bestStart = runStart
      bestLength = length
    }
  })
  if (bestLength < 2) return values.join(':')
  return `${values.slice(0, bestStart).join(':')}::${values.slice(bestStart + bestLength).join(':')}`
}

/** نشست‌های فعال: هر ردیف فقط شناسه دارد؛ توکن نشست هرگز به مرورگر فرستاده نمی‌شود */
export function SessionsPanel({ sessions }: { sessions: SessionView[] }) {
  const router = useRouter()
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  function revoke(id: string) {
    setError(null)
    setPendingId(id)
    startTransition(async () => {
      const result = await revokeSessionAction({ sessionId: id })
      setPendingId(null)
      if (!result.ok) return setError(result.error)
      router.refresh()
    })
  }

  function revokeOthers() {
    if (!window.confirm('همهٔ نشست‌های دیگر (سایر دستگاه‌ها و مرورگرها) پایان می‌یابند. ادامه می‌دهید؟')) return
    setError(null)
    setPendingId('others')
    startTransition(async () => {
      const result = await revokeOtherSessionsAction()
      setPendingId(null)
      if (!result.ok) return setError(result.error)
      router.refresh()
    })
  }

  const others = sessions.filter((s) => !s.current).length

  return (
    <div className="space-y-3">
      <ErrorBox message={error} />
      <div className="card divide-y divide-[var(--border)]">
        {sessions.length === 0 ? (
          <p className="p-6 text-center text-xs text-[var(--muted-foreground)]">نشست فعالی پیدا نشد.</p>
        ) : (
          sessions.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                  {describeDevice(s.userAgent)}
                  {s.current ? (
                    <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-foreground)]">
                      این دستگاه
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                  ورود: {formatJalaliDateTime(s.createdAt)} · اعتبار تا {formatJalaliDateTime(s.expiresAt)}
                  {(() => {
                    const ip = formatIpAddress(s.ipAddress)
                    return ip ? (
                      <>
                        {' '}
                        · IP: <span dir="ltr">{ip}</span>
                      </>
                    ) : null
                  })()}
                </div>
              </div>
              {s.current ? null : (
                <button
                  type="button"
                  disabled={pendingId !== null}
                  onClick={() => revoke(s.id)}
                  className="h-8 rounded-lg bg-red-50 px-2.5 text-xs font-medium text-red-700 disabled:opacity-50"
                >
                  {pendingId === s.id ? '…' : 'پایان نشست'}
                </button>
              )}
            </div>
          ))
        )}
      </div>
      {others > 0 ? (
        <button
          type="button"
          disabled={pendingId !== null}
          onClick={revokeOthers}
          className="btn-secondary h-9 px-3 text-xs"
        >
          پایان دادن به همهٔ {others} نشست دیگر
        </button>
      ) : null}
    </div>
  )
}

/* ────────────────────────── جابه‌جایی بین مجموعه‌ها ────────────────────────── */

/** اگر کاربر در چند مجموعه عضو باشد، مجموعهٔ فعال را عوض می‌کند (کوکی سرور-only) */
export function OrgSwitcher({
  orgs,
  activeOrgId,
}: {
  orgs: { orgId: string; orgName: string; role: Role }[]
  activeOrgId: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const active = orgs.find((o) => o.orgId === activeOrgId)

  if (orgs.length <= 1) {
    return (
      <div className="px-2 pb-2">
        <div className="truncate text-xs font-bold">{active?.orgName ?? ''}</div>
      </div>
    )
  }

  return (
    <div className="px-2 pb-2">
      <label className="block">
        <span className="mb-1 block text-[10px] text-[var(--muted-foreground)]">مجموعهٔ فعال</span>
        <select
          value={activeOrgId}
          disabled={pending}
          aria-label="تغییر مجموعهٔ فعال"
          onChange={(e) => {
            const orgId = e.target.value
            if (orgId === activeOrgId) return
            setError(null)
            startTransition(async () => {
              const result = await switchOrgAction({ orgId })
              if (!result.ok) {
                setError(result.error)
                return
              }
              // پس از عوض شدن مجموعه، صفحه به داشبورد همان مجموعه می‌رود تا صفحهٔ قبلی با شناسه‌های مجموعهٔ دیگر باز نشود
              router.replace('/app')
              router.refresh()
            })
          }}
          className="h-9 w-full rounded-lg border border-[var(--input)] bg-white px-2 text-xs font-bold"
        >
          {orgs.map((o) => (
            <option key={o.orgId} value={o.orgId}>
              {o.orgName} — {roleLabels[o.role]}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="mt-1 text-[11px] text-[var(--destructive)]">{error}</p> : null}
    </div>
  )
}

/* ────────────────────────── ابزار ────────────────────────── */

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        } catch {
          setCopied(false)
        }
      }}
      className="btn-secondary h-10 px-3 text-xs"
    >
      {copied ? 'کپی شد ✓' : 'کپی'}
    </button>
  )
}
