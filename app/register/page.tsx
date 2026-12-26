import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionContext } from '@/lib/auth-guards'
import { RegisterForm } from '@/components/auth-forms'

export const metadata = { title: 'ساخت حساب' }

export default async function RegisterPage() {
  const ctx = await getSessionContext()
  if (ctx) redirect('/app')

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="card w-full max-w-sm p-6">
        <Link href="/" className="mb-6 flex items-center justify-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--primary)] text-base font-black text-white">ت</span>
          <span className="text-base font-extrabold">تضمین وب</span>
        </Link>
        <h1 className="mb-1 text-center text-lg font-extrabold">ساخت حساب و مجموعه</h1>
        <p className="mb-6 text-center text-xs text-[var(--muted-foreground)]">
          با ساخت حساب، مجموعهٔ شما با دفتر حساب‌های استاندارد آماده می‌شود.
        </p>
        <RegisterForm />
      </div>
    </div>
  )
}
