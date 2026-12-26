/**
 * دادهٔ ناوبری — در ماژول سرور و کلاینت قابل استفاده است (بدون 'use client').
 * کامپوننت‌های نمایشی در components/nav-links.tsx قرار دارند.
 */
export type NavItem = { href: string; label: string; icon: NavIconName; exact?: boolean }

export type NavIconName =
  | 'home'
  | 'sales'
  | 'purchases'
  | 'storage'
  | 'finance'
  | 'cheques'
  | 'parties'
  | 'products'
  | 'reports'
  | 'settings'
  | 'more'
  | 'bank'

export const mainNav: NavItem[] = [
  { href: '/app', label: 'داشبورد', icon: 'home', exact: true },
  { href: '/app/sales', label: 'فروش', icon: 'sales' },
  { href: '/app/purchases', label: 'خرید', icon: 'purchases' },
  { href: '/app/storage', label: 'سردخانه', icon: 'storage' },
  { href: '/app/finance', label: 'دریافت و پرداخت', icon: 'finance' },
  { href: '/app/cheques', label: 'چک‌ها', icon: 'cheques' },
  { href: '/app/parties', label: 'طرف‌حساب‌ها', icon: 'parties' },
  { href: '/app/products', label: 'کالاها', icon: 'products' },
  { href: '/app/reports', label: 'گزارش‌ها', icon: 'reports' },
  { href: '/app/settings', label: 'تنظیمات', icon: 'settings' },
]

export const bottomNav: NavItem[] = [
  { href: '/app', label: 'داشبورد', icon: 'home', exact: true },
  { href: '/app/sales', label: 'فروش', icon: 'sales' },
  { href: '/app/finance', label: 'مالی', icon: 'finance' },
  { href: '/app/cheques', label: 'چک‌ها', icon: 'cheques' },
  { href: '/app/more', label: 'بیشتر', icon: 'more' },
]
