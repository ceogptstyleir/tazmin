import Link from 'next/link'
import { getSessionContext } from '@/lib/auth-guards'
import { visibleNav } from '@/components/app-shell'
import { MoreList } from '@/components/nav-links'
import { mainNav } from '@/components/nav-items'
import { OrgSwitcher } from '@/components/forms/org-forms'
import { NewOrgForm } from '@/components/auth-forms'
import { logoutAction } from '@/app/actions/auth'
import { PageHeader } from '@/components/ui'
import { roleLabels } from '@/lib/domain'
import { registrationMode } from '@/lib/env'
import { LogOut, ShieldCheck } from 'lucide-react'

export const metadata = { title: 'بیشتر' }

export default async function MorePage() {
  const ctx = await getSessionContext()
  if (!ctx) return null
  const canCreateOrg = registrationMode() === 'open'
  const items = visibleNav(ctx, mainNav).filter((i) => i.href !== '/app')
  return (
    <div className="space-y-5">
      <PageHeader title="بیشتر" subtitle={`${ctx.userName} (${roleLabels[ctx.role]})`} />
      <MoreList items={items} />

      {ctx.orgs.length > 1 ? (
        <div className="card p-4">
          <div className="mb-2 text-xs font-bold">مجموعه‌های شما</div>
          <OrgSwitcher
            orgs={ctx.orgs.map((org) => ({ orgId: org.orgId, orgName: org.orgName, role: org.role }))}
            activeOrgId={ctx.orgId}
          />
        </div>
      ) : null}

      {canCreateOrg ? (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-bold">ساخت مجموعهٔ جدید (مثلاً برای شعبهٔ دوم)</summary>
          <p className="mb-3 mt-2 text-[11px] leading-5 text-[var(--muted-foreground)]">
            یک دفتر کل جدا با دفتر حساب‌های استاندارد ساخته می‌شود و شما مالک آن خواهید بود. داده‌های دو مجموعه کاملاً
            جدا می‌مانند.
          </p>
          <NewOrgForm />
        </details>
      ) : null}

      <div className="card p-4">
        <div className="mb-3 text-xs text-[var(--muted-foreground)]">
          <span className="font-bold text-[var(--foreground)]">{ctx.orgName}</span> · {ctx.userEmail}
        </div>
        <Link
          href="/app/settings?tab=security"
          className="btn-secondary mb-2 flex w-full items-center justify-center gap-2"
        >
          <ShieldCheck className="size-4" /> امنیت حساب (رمز عبور و نشست‌ها)
        </Link>
        <form action={logoutAction}>
          <button type="submit" className="btn-secondary w-full text-[var(--destructive)]">
            <LogOut className="size-4" /> خروج از حساب
          </button>
        </form>
      </div>
      <p className="text-center text-[11px] text-[var(--muted-foreground)]">
        <Link href="/" className="hover:text-[var(--primary)]">
          تضمین وب — نسخهٔ ابری حسابداری میوه و تره‌بار
        </Link>
      </p>
    </div>
  )
}
