import Link from 'next/link'
import type { ReactNode } from 'react'
import type { SessionContext } from '@/lib/auth-guards'
import { hasPermission } from '@/lib/auth-guards'
import type { Permission } from '@/lib/domain'
import { logoutAction } from '@/app/actions/auth'
import { BottomNav, SidebarNav } from '@/components/nav-links'
import { bottomNav, mainNav, type NavItem } from '@/components/nav-items'
import { OrgSwitcher } from '@/components/forms/org-forms'
import { LogOut } from 'lucide-react'

/**
 * نگاشت هر بخش به مجوزی که برای دیدنش لازم است. «تنظیمات» عمداً مجوز ندارد:
 * تب «امنیت حساب» حق هر عضو است و بقیهٔ تب‌ها در خود صفحه بر اساس مجوز فیلتر می‌شوند.
 */
const navPermission: Record<string, Permission> = {
  '/app/sales': 'sales.view',
  '/app/purchases': 'purchases.view',
  '/app/storage': 'storage.view',
  '/app/finance': 'finance.view',
  '/app/cheques': 'finance.view',
  '/app/parties': 'parties.view',
  '/app/products': 'products.view',
  '/app/reports': 'reports.view',
}

export function visibleNav(ctx: SessionContext, items: NavItem[]): NavItem[] {
  return items.filter((item) => {
    const perm = navPermission[item.href]
    return !perm || hasPermission(ctx, perm)
  })
}

export function AppShell({ ctx, children }: { ctx: SessionContext; children: ReactNode }) {
  const items = visibleNav(ctx, mainNav)
  const mobileItems = bottomNav.filter((i) => i.href !== '/app/more' || items.length > 5)

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="no-print fixed inset-y-0 right-0 z-40 hidden w-64 flex-col border-l border-[var(--border)] bg-white px-3 py-4 lg:flex">
        <Link href="/app" className="mb-5 flex items-center gap-2 px-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--primary)] text-base font-black text-white">
            ت
          </span>
          <span className="leading-tight">
            <span className="block text-base font-extrabold">تضمین وب</span>
            <span className="block text-[10px] text-[var(--muted-foreground)]">حسابداری میوه و تره‌بار</span>
          </span>
        </Link>
        <div className="flex-1 overflow-y-auto">
          <SidebarNav items={items} />
        </div>
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <OrgSwitcher
            orgs={ctx.orgs.map((org) => ({ orgId: org.orgId, orgName: org.orgName, role: org.role }))}
            activeOrgId={ctx.orgId}
          />
          <div className="px-2 pb-2">
            <div className="truncate text-[11px] text-[var(--muted-foreground)]">{ctx.userName}</div>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-[var(--muted-foreground)] hover:bg-[var(--secondary)]"
            >
              <LogOut className="size-4" />
              خروج از حساب
            </button>
          </form>
        </div>
      </aside>

      <div className="app-main-wrap flex min-h-dvh flex-1 flex-col lg:mr-64">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border)] bg-white/90 px-4 backdrop-blur lg:hidden">
          <Link href="/app" className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-[var(--primary)] text-sm font-black text-white">
              ت
            </span>
            <span className="text-sm font-extrabold">تضمین وب</span>
          </Link>
          <span className="max-w-[55%] truncate text-[11px] text-[var(--muted-foreground)]">{ctx.orgName}</span>
        </header>
        <main className="app-main mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-4 lg:px-8 lg:pb-10 lg:pt-8">
          {children}
        </main>
        <BottomNav items={mobileItems} />
      </div>
    </div>
  )
}
