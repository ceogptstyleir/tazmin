/** @type {import('next').NextConfig} */
import { fileURLToPath } from 'node:url'

const isProd = process.env.NODE_ENV === 'production'

/*
 * Content-Security-Policy در proxy.ts صادر می‌شود (با nonce یکتا برای هر درخواست) و اینجا عمداً تکرار نمی‌شود
 * تا هدر تکراری تولید نشود. بقیهٔ هدرهای امنیتی برای همهٔ پاسخ‌ها (از جمله فایل‌های استاتیک) اینجا تنظیم می‌شوند.
 */
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  // فقط وقتی سایت روی HTTPS سرو می‌شود معنا دارد؛ مرورگرها آن را روی HTTP ساده نادیده می‌گیرند
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
]

const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // خروجی مستقل فقط برای ایمیج داکر (NEXT_OUTPUT=standalone)؛ در حالت عادی `next start` کار می‌کند
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  // ریشهٔ workspace صریحاً همین پوشه است تا lockfile پوشهٔ والد نادیده گرفته شود
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
  images: { unoptimized: true },
  experimental: {
    serverActions: {
      // بدنهٔ اسناد (ردیف‌ها، مخارج، شرکا) اشیای کوچک JSON است
      bodySizeLimit: '256kb',
    },
  },
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }]
  },
}

export default nextConfig
