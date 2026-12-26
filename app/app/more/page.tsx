import Link from 'next/link'
import { requireContext } from '@/lib/auth-guards'
import { visibleNav } from '@/components/app-shell'
import { MoreList } from '@/components/nav-links'
import { mainNav } from '@/components/nav-items'
import { logoutAction } from '@/app/actions/auth'
import { PageHeader } from '@/components/ui'
import { roleLabels } from '@/lib/domain'
import { LogOut } from 'lucide-react'

export const metadata = { title: 'بیشتر' }

export default async function MorePage() {
  const ctx = await requireContext()
  const items = visibleNav(ctx, mainNav).filter((i) => i.href !== '/app')
  return (
    <div className="space-y-5">
      <PageHeader title="بیشتر" subtitle={`${ctx.orgName} · ${ctx.userName} (${roleLabels[ctx.role]})`} />
      <MoreList items={items} />
      <div className="card p-4">
        <div className="mb-3 text-xs text-[var(--muted-foreground)]">
          دسترسی‌های شما: {ctx.permissions.length} مجوز · نقش: {roleLabels[ctx.role]}
        </div>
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
