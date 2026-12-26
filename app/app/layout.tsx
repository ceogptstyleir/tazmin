import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getSessionContext, getSessionUser } from '@/lib/auth-guards'
import { AppShell } from '@/components/app-shell'
import { logoutAction } from '@/app/actions/auth'
import { registrationMode } from '@/lib/env'
import { NewOrgForm } from '@/components/auth-forms'

export const dynamic = 'force-dynamic'

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await getSessionContext()
  if (ctx) return <AppShell ctx={ctx}>{children}</AppShell>

  // وارد شده ولی عضو هیچ مجموعهٔ فعالی نیست (عضویت غیرفعال/حذف‌شده): پیام واضح به‌جای حلقهٔ ورود
  const user = await getSessionUser()
  if (!user) redirect('/login')
  return <NoOrgAccess userName={user.name} canCreateOrg={registrationMode() === 'open'} />
}

function NoOrgAccess({ userName, canCreateOrg }: { userName: string; canCreateOrg: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 py-10 text-center">
      <div className="card w-full max-w-sm p-6">
        <h1 className="text-lg font-extrabold">در هیچ مجموعهٔ فعالی عضو نیستید</h1>
        <p className="mt-2 text-xs leading-6 text-[var(--muted-foreground)]">
          {userName} عزیز، حساب کاربری شما معتبر است اما عضویت فعالی در هیچ مجموعه‌ای ندارید. اگر عضویت شما غیرفعال شده
          است، از مدیر مجموعه بخواهید دوباره شما را اضافه یا دعوت کند.
        </p>
        {canCreateOrg ? (
          <div className="mt-5 text-right">
            <h2 className="mb-2 text-sm font-bold">یا یک مجموعهٔ جدید بسازید</h2>
            <NewOrgForm />
          </div>
        ) : null}
        <form action={logoutAction} className="mt-4">
          <button type="submit" className="btn-secondary w-full">
            خروج از حساب
          </button>
        </form>
      </div>
    </div>
  )
}
