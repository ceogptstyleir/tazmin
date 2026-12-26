import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth-guards'
import { registrationMode } from '@/lib/env'
import { peekInvitation } from '@/lib/services/org'
import { TOKEN_RE } from '@/lib/validation/schemas'
import { AcceptInvite, RegisterForm } from '@/components/auth-forms'
import { roleLabels, type InvitableRole } from '@/lib/domain'

export const metadata = { title: 'ساخت حساب' }

type SearchParams = Promise<{ invite?: string }>

function AuthCard({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="card w-full max-w-sm p-6">
        <Link href="/" className="mb-6 flex items-center justify-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--primary)] text-base font-black text-white">
            ت
          </span>
          <span className="text-base font-extrabold">تضمین وب</span>
        </Link>
        <h1 className="mb-1 text-center text-lg font-extrabold">{title}</h1>
        <p className="mb-6 text-center text-xs leading-6 text-[var(--muted-foreground)]">{description}</p>
        {children}
      </div>
    </div>
  )
}

export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams
  const rawInvite = typeof sp.invite === 'string' ? sp.invite : ''
  const token = TOKEN_RE.test(rawInvite) ? rawInvite : null

  // با لینک دعوت معتبر: پیش‌نمایش دعوت (بدون مصرف‌کردن)
  const invite = token ? await peekInvitation(token) : null
  if (token && !invite) {
    return (
      <AuthCard
        title="لینک دعوت معتبر نیست"
        description="این لینک منقضی، لغو یا قبلاً استفاده شده است. از مدیر مجموعه بخواهید دعوت جدیدی بفرستد."
      >
        <Link href="/login" className="btn-primary block w-full text-center">
          ورود به حساب
        </Link>
      </AuthCard>
    )
  }

  // کاربر واردشده: ثبت‌نام مجدد لازم نیست؛ دعوت را می‌پذیرد یا به حسابش می‌رود
  const user = await getSessionUser()
  if (user) {
    if (invite) {
      return (
        <AuthCard
          title={`دعوت به مجموعهٔ «${invite.orgName}»`}
          description={`این دعوت برای ایمیل ${invite.email} صادر شده است.`}
        >
          {invite.email.toLowerCase() === user.email.toLowerCase() ? (
            <AcceptInvite token={token!} role={invite.role} orgName={invite.orgName} />
          ) : (
            <p className="text-center text-xs leading-6 text-[var(--destructive)]">
              شما با حساب دیگری وارد شده‌اید. برای پذیرش این دعوت، ابتدا از این حساب خارج شوید.
            </p>
          )}
        </AuthCard>
      )
    }
    redirect('/app')
  }

  if (invite) {
    return (
      <AuthCard
        title={`دعوت به مجموعهٔ «${invite.orgName}»`}
        description={`برای پیوستن با نقش «${roleLabels[invite.role as InvitableRole]}»، با ایمیل دعوت‌شده حساب بسازید.`}
      >
        <RegisterForm invite={{ token: token!, email: invite.email }} />
      </AuthCard>
    )
  }

  if (registrationMode() === 'invite') {
    return (
      <AuthCard
        title="ثبت‌نام فقط با دعوت"
        description="ثبت‌نام در این سامانه فقط با دعوت یکی از مجموعه‌ها انجام می‌شود. لینک دعوت را از مدیر مجموعهٔ خود بگیرید و باز کنید."
      >
        <Link href="/login" className="btn-primary block w-full text-center">
          ورود به حساب
        </Link>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="ساخت حساب و مجموعه"
      description="با ساخت حساب، مجموعهٔ شما با دفتر حساب‌های استاندارد آماده می‌شود."
    >
      <RegisterForm />
    </AuthCard>
  )
}
