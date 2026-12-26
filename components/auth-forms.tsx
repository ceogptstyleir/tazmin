'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useActionState, useState, useTransition } from 'react'
import {
  acceptInviteAction,
  createOrgAction,
  loginAction,
  registerAction,
  type AuthFormState,
} from '@/app/actions/auth'
import { SubmitButton } from '@/components/submit-button'
import { ErrorBox, SuccessBox } from '@/components/ui'
import { roleLabels, type InvitableRole } from '@/lib/domain'

export function LoginForm({ inviteOnly = false }: { inviteOnly?: boolean }) {
  const [state, formAction] = useActionState<AuthFormState, FormData>(loginAction, undefined)
  return (
    <form action={formAction} className="space-y-4">
      <ErrorBox message={state?.error} />
      <label className="block">
        <span className="field-label">ایمیل</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          dir="ltr"
          className="field-input text-left"
          placeholder="you@example.com"
        />
      </label>
      <label className="block">
        <span className="field-label">رمز عبور</span>
        <input
          name="password"
          type="password"
          required
          autoComplete="current-password"
          dir="ltr"
          className="field-input text-left"
        />
      </label>
      <SubmitButton className="btn-primary w-full" pendingLabel="در حال ورود…">
        ورود به حساب
      </SubmitButton>
      <p className="text-center text-xs text-[var(--muted-foreground)]">
        {inviteOnly ? (
          'ثبت‌نام در این سامانه فقط با دعوت یکی از مجموعه‌ها انجام می‌شود. اگر لینک دعوت دارید، آن را باز کنید.'
        ) : (
          <>
            حساب ندارید؟{' '}
            <Link href="/register" className="font-bold text-[var(--primary)]">
              ساخت حساب و مجموعه
            </Link>
          </>
        )}
      </p>
    </form>
  )
}

/**
 * ثبت‌نام: حالت عادی (کاربر + مجموعهٔ جدید) یا با لینک دعوت
 * (ایمیل از دعوت می‌آید و قابل تغییر نیست؛ مجموعه از دعوت خوانده می‌شود).
 */
export function RegisterForm({ invite }: { invite?: { token: string; email: string } }) {
  const [state, formAction] = useActionState<AuthFormState, FormData>(registerAction, undefined)
  return (
    <form action={formAction} className="space-y-4">
      <ErrorBox message={state?.error} />
      {invite ? <input type="hidden" name="invite" value={invite.token} /> : null}
      <label className="block">
        <span className="field-label">نام و نام خانوادگی</span>
        <input name="name" required autoComplete="name" className="field-input" placeholder="مثلاً: علی رضایی" />
      </label>
      {invite ? (
        <label className="block">
          <span className="field-label">ایمیل (طبق دعوت)</span>
          {/* فقط‌خواندنی و از پیش پرشده؛ سرور هم ایمیل را با دعوت مقایسه می‌کند */}
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            dir="ltr"
            readOnly
            defaultValue={invite.email}
            className="field-input cursor-not-allowed bg-[var(--muted)] text-left"
          />
          <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
            این دعوت فقط برای همین ایمیل صادر شده است.
          </span>
        </label>
      ) : (
        <>
          <label className="block">
            <span className="field-label">نام مجموعه (مغازه / شرکت)</span>
            <input name="orgName" required className="field-input" placeholder="مثلاً: میوه‌فروشی مرکزی" />
          </label>
          <label className="block">
            <span className="field-label">ایمیل</span>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              dir="ltr"
              className="field-input text-left"
              placeholder="you@example.com"
            />
          </label>
        </>
      )}
      <label className="block">
        <span className="field-label">رمز عبور</span>
        <input
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          dir="ltr"
          className="field-input text-left"
        />
        <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">حداقل ۱۰ کاراکتر، شامل حرف و عدد.</span>
      </label>
      <SubmitButton className="btn-primary w-full" pendingLabel="در حال ساخت حساب…">
        {invite ? 'ساخت حساب و پیوستن به مجموعه' : 'ساخت حساب و شروع'}
      </SubmitButton>
      <p className="text-center text-xs text-[var(--muted-foreground)]">
        قبلاً ثبت‌نام کرده‌اید؟{' '}
        <Link
          href={`/login${invite ? `?invite=${encodeURIComponent(invite.token)}` : ''}`}
          className="font-bold text-[var(--primary)]"
        >
          ورود
        </Link>
      </p>
    </form>
  )
}

function AcceptInviteForm({ token }: { token: string }) {
  const [state, formAction] = useActionState<AuthFormState, FormData>(acceptInviteAction, undefined)
  return (
    <form action={formAction} className="space-y-4">
      <ErrorBox message={state?.error} />
      <input type="hidden" name="invite" value={token} />
      <SubmitButton className="btn-primary w-full" pendingLabel="در حال پیوستن…">
        پیوستن به این مجموعه
      </SubmitButton>
    </form>
  )
}

/** کاربر واردشدهٔ فعلی یک دعوت را می‌پذیرد (بدون ثبت‌نام مجدد) */
export function AcceptInvite({ token, role, orgName }: { token: string; role: InvitableRole; orgName: string }) {
  return (
    <div className="space-y-3">
      <p className="text-center text-xs leading-6 text-[var(--muted-foreground)]">
        شما با این حساب وارد شده‌اید. با تأیید، به‌عنوان «{roleLabels[role]}» عضو مجموعهٔ «{orgName}» می‌شوید.
      </p>
      <AcceptInviteForm token={token} />
    </div>
  )
}

/** ساخت مجموعهٔ جدید برای کاربری که وارد شده است */
export function NewOrgForm() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [orgName, setOrgName] = useState('')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    startTransition(async () => {
      const result = await createOrgAction({ orgName: orgName.trim() })
      if (!result.ok) return setError(result.error)
      setSuccess('مجموعه ساخته شد؛ در حال انتقال…')
      router.replace('/app')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox message={error} />
      <SuccessBox message={success} />
      <label className="block">
        <span className="field-label">نام مجموعهٔ جدید</span>
        <input
          value={orgName}
          onChange={(e) => setOrgName(e.target.value)}
          required
          minLength={2}
          maxLength={255}
          className="field-input"
          placeholder="مثلاً: میوه‌فروشی مرکزی"
        />
      </label>
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? 'در حال ساخت…' : 'ساخت مجموعه و شروع'}
      </button>
    </form>
  )
}
