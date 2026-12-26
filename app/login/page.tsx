import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionContext } from '@/lib/auth-guards'
import { registrationMode } from '@/lib/env'
import { LoginForm } from '@/components/auth-forms'

export const metadata = { title: 'ورود' }

export default async function LoginPage() {
  const ctx = await getSessionContext()
  if (ctx) redirect('/app')

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="card w-full max-w-sm p-6">
        <Link href="/" className="mb-6 flex items-center justify-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--primary)] text-base font-black text-white">
            ت
          </span>
          <span className="text-base font-extrabold">تضمین وب</span>
        </Link>
        <h1 className="mb-1 text-center text-lg font-extrabold">ورود به حساب</h1>
        <p className="mb-6 text-center text-xs text-[var(--muted-foreground)]">
          برای ورود، ایمیل و رمز عبور خود را وارد کنید.
        </p>
        <LoginForm inviteOnly={registrationMode() === 'invite'} />
      </div>
    </div>
  )
}
