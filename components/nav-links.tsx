'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BarChart3,
  Boxes,
  ChevronLeft,
  CreditCard,
  FileText,
  Home,
  Landmark,
  LayoutGrid,
  Package,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
} from 'lucide-react'
import type { NavItem, NavIconName } from '@/components/nav-items'

const icons: Record<NavIconName, typeof Home> = {
  home: Home,
  sales: FileText,
  purchases: ShoppingCart,
  storage: Boxes,
  finance: Wallet,
  cheques: CreditCard,
  parties: Users,
  products: Package,
  reports: BarChart3,
  settings: Settings,
  more: LayoutGrid,
  bank: Landmark,
}

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href
  return pathname === item.href || pathname.startsWith(item.href + '/')
}

export function SidebarNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname()
  return (
    <nav className="flex flex-col gap-0.5">
      {items.map((item) => {
        const Icon = icons[item.icon]
        const active = isActive(pathname, item)
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition ${
              active
                ? 'bg-[var(--accent)] font-bold text-[var(--accent-foreground)]'
                : 'text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]'
            }`}
          >
            <Icon className="size-[18px]" strokeWidth={1.8} />
            <span>{item.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}

export function BottomNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname()
  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {items.map((item) => {
          const Icon = icons[item.icon]
          const active = isActive(pathname, item)
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-1 py-2 text-[10px] font-medium transition ${
                active ? 'text-[var(--primary)]' : 'text-[var(--muted-foreground)]'
              }`}
            >
              <Icon className="size-5" strokeWidth={active ? 2.2 : 1.7} />
              <span>{item.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

export function MoreList({ items }: { items: NavItem[] }) {
  return (
    <div className="card divide-y divide-[var(--border)] overflow-hidden">
      {items.map((item) => {
        const Icon = icons[item.icon]
        return (
          <Link
            key={item.href}
            href={item.href}
            className="flex items-center gap-3 px-4 py-3.5 text-sm hover:bg-[var(--secondary)]"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)]">
              <Icon className="size-[18px]" strokeWidth={1.8} />
            </span>
            <span className="flex-1 font-medium">{item.label}</span>
            <ChevronLeft className="size-4 text-[var(--muted-foreground)]" />
          </Link>
        )
      })}
    </div>
  )
}
