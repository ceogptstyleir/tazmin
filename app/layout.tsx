import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'

/* IRANSansX FaNum — ارقام فارسی و وزن‌های کامل؛ فونت‌ها محلی هستند تا وابستگی به CDN نباشد */
const iransans = localFont({
  src: [
    { path: '../public/fonts/iransansx/IRANSansXFaNum-Light.woff', weight: '300' },
    { path: '../public/fonts/iransansx/IRANSansXFaNum-Regular.woff', weight: '400' },
    { path: '../public/fonts/iransansx/IRANSansXFaNum-Medium.woff', weight: '500' },
    { path: '../public/fonts/iransansx/IRANSansXFaNum-DemiBold.woff', weight: '600' },
    { path: '../public/fonts/iransansx/IRANSansXFaNum-Bold.woff', weight: '700' },
    { path: '../public/fonts/iransansx/IRANSansXFaNum-ExtraBold.woff', weight: '800' },
  ],
  variable: '--font-iransans',
  display: 'swap',
})

export const metadata: Metadata = {
  title: {
    default: 'تضمین وب | نرم‌افزار حسابداری و حق‌العمل میوه و تره‌بار',
    template: '%s | تضمین وب',
  },
  description:
    'نرم‌افزار ابری حسابداری، فروش حق‌العمل، خرید، سردخانه، دریافت و پرداخت و مدیریت چک برای میوه و تره‌بار — موبایل‌اول، امن و دقیق.',
  applicationName: 'تضمین وب',
  formatDetection: { telephone: false },
}

export const viewport: Viewport = {
  themeColor: '#0f766e',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
}

/*
 * CSP با nonce یکتا برای هر درخواست در proxy.ts صادر می‌شود؛ صفحهٔ از پیش رندرشده (استاتیک) nonce کهنه
 * خواهد داشت، بنابراین همهٔ صفحات پویا رندر می‌شوند. این برنامه به‌هرحال مبتنی بر سشن است.
 */
export const dynamic = 'force-dynamic'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={`${iransans.variable}`} suppressHydrationWarning>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  )
}
