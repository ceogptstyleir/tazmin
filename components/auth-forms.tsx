'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { loginAction, registerAction, type AuthFormState } from '@/app/actions/auth'
import { SubmitButton } from '@/components/submit-button'
import { ErrorBox } from '@/components/ui'

export function LoginForm() {
  const [state, formAction] = useActionState<AuthFormState, FormData>(loginAction, undefined)
  return (
    <form action={formAction} className="space-y-4">
      <ErrorBox message={state?.error} />
      <label className="block">
        <span className="field-label">ایمیل</span>
        <input name="email" type="email" required autoComplete="email" dir="ltr" className="field-input text-left" placeholder="you@example.com" />
      </label>
      <label className="block">
        <span className="field-label">رمز عبور</span>
        <input name="password" type="password" required autoComplete="current-password" dir="ltr" className="field-input text-left" />
      </label>
      <SubmitButton className="btn-primary w-full" pendingLabel="در حال ورود…">
        ورود به حساب
      </SubmitButton>
      <p className="text-center text-xs text-[var(--muted-foreground)]">
        حساب ندارید؟{' '}
        <Link href="/register" className="font-bold text-[var(--primary)]">
          ساخت حساب و مجموعه
        </Link>
      </p>
    </form>
  )
}

export function RegisterForm() {
  const [state, formAction] = useActionState<AuthFormState, FormData>(registerAction, undefined)
  return (
    <form action={formAction} className="space-y-4">
      <ErrorBox message={state?.error} />
      <label className="block">
        <span className="field-label">نام و نام خانوادگی</span>
        <input name="name" required autoComplete="name" className="field-input" placeholder="مثلاً: علی رضایی" />
      </label>
      <label className="block">
        <span className="field-label">نام مجموعه (مغازه / شرکت)</span>
        <input name="orgName" required className="field-input" placeholder="مثلاً: میوه‌فروشی مرکزی" />
      </label>
      <label className="block">
        <span className="field-label">ایمیل</span>
        <input name="email" type="email" required autoComplete="email" dir="ltr" className="field-input text-left" placeholder="you@example.com" />
      </label>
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
        ساخت حساب و شروع
      </SubmitButton>
      <p className="text-center text-xs text-[var(--muted-foreground)]">
        قبلاً ثبت‌نام کرده‌اید؟{' '}
        <Link href="/login" className="font-bold text-[var(--primary)]">
          ورود
        </Link>
      </p>
    </form>
  )
}
