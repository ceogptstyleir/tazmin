import { NextResponse, type NextRequest } from 'next/server'

/**
 * proxy (جانشین middleware در Next 16) — تنها نقطهٔ ورود همهٔ درخواست‌ها.
 *
 * ۱) سطح HTTP عمومی Better Auth بسته است. احراز هویت فقط از طریق Server Actionهای خود برنامه انجام
 *    می‌شود؛ بنابراین endpointهای عمومی ثبت‌نام/ورود/تغییر ایمیل و … از بیرون قابل فراخوانی نیستند.
 * ۲) هدر نشانگر «فراخوانی داخلی» از درخواست‌های ورودی حذف می‌شود تا هیچ کلاینتی نتواند خودش را
 *    فراخوانی داخلی سرور جا بزند و از محدودسازی نرخ عبور کند.
 * ۳) Content-Security-Policy با nonce یکتا برای هر درخواست صادر می‌شود؛ اسکریپت‌های درون‌خطی بدون
 *    nonce توسط مرورگر اجرا نمی‌شوند ('><script> تزریقی حتی در صورت XSS کار نمی‌کند).
 */

const INTERNAL_CALL_HEADER = 'x-tazmin-internal'
const AUTH_API_PREFIX = '/api/auth'

/** nonce تصادفی هر درخواست (base64) — در Edge و Node هر دو قابل اجرا */
function newNonce(): string {
  return btoa(crypto.randomUUID())
}

function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === 'development'
  return [
    `default-src 'self'`,
    // در توسعه unsafe-eval برای HMR لازم است؛ در تولید هیچ اسکریپت درون‌خطی بدون nonce اجرا نمی‌شود
    `script-src 'self' 'nonce-${nonce}'${isDev ? " 'unsafe-eval'" : ''}`,
    // استایل‌های درون‌خطی (Tailwind و style prop) مجازند؛ در قبال اسکریپت trade-off پذیرفته‌شده
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    `connect-src 'self'${isDev ? ' ws:' : ''}`,
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
  ].join('; ')
}

export default function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  if (pathname === AUTH_API_PREFIX || pathname.startsWith(`${AUTH_API_PREFIX}/`)) {
    return new Response('Not Found', { status: 404 })
  }

  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete(INTERNAL_CALL_HEADER)

  const nonce = newNonce()
  // Next.js این هدر را می‌خواند و nonce را روی اسکریپت‌های خودش می‌گذارد
  requestHeaders.set('x-nonce', nonce)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('Content-Security-Policy', buildCsp(nonce))
  return response
}

export const config = {
  // همهٔ مسیرها به‌جز فایل‌های استاتیک خود Next و فایل‌های عمومی با پسوند شناخته‌شده
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpe?g|gif|webp|ico|woff2?|ttf|txt|xml)$).*)'],
}
