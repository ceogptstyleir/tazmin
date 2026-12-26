import { headers } from 'next/headers'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { nextCookies } from 'better-auth/next-js'
import { db } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { assertEnvConfigured, authIpOptions } from '@/lib/env'

const baseURL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000'
const AUTH_PATH = '/api/auth'

const trustedOrigins = [
  baseURL,
  ...(process.env.NODE_ENV === 'development' ? ['http://localhost:3000', 'http://127.0.0.1:3000'] : []),
].filter((origin, index, all) => Boolean(origin) && all.indexOf(origin) === index)

/**
 * هدر نشانگر فراخوانی داخلی (Server Action). چون درخواست‌های ورودی از proxy.ts می‌گذرند و
 * این هدر آنجا حذف می‌شود، هیچ کلاینتی نمی‌تواند خودش را «فراخوانی داخلی» جا بزند.
 * محدودسازی نرخ فراخوانی‌های داخلی با lib/throttle انجام می‌شود (مبتنی بر ایمیل/کاربر).
 */
export const INTERNAL_CALL_HEADER = 'x-tazmin-internal'

/** سقفهای ویژهٔ مسیرهای HTTP عمومی احراز هویت */
const HTTP_RATE_LIMITS: Record<string, { window: number; max: number }> = {
  '/sign-in/email': { window: 60, max: 8 },
  '/sign-up/email': { window: 300, max: 5 },
}

function isInternalCall(req: Request): boolean {
  return req.headers.get(INTERNAL_CALL_HEADER) === '1'
}

function authPathOf(req: Request): string {
  let pathname = req.url
  try {
    pathname = new URL(req.url).pathname
  } catch {
    // آدرس نسبی؛ همان مقدار خام استفاده می‌شود
  }
  const index = pathname.indexOf(AUTH_PATH)
  return index >= 0 ? pathname.slice(index + AUTH_PATH.length) : pathname
}

const instance = betterAuth({
  database: drizzleAdapter(db, {
    provider: 'mysql',
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL,
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // ۷ روز
    updateAge: 60 * 60 * 24, // تمدید روزانه
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      // فراخوانی داخلی (Server Action): بدون سطل مشترک؛ محدودسازی با lib/throttle.
      // مسیرهای HTTP عمومی: سقفهای ویژه و در غیر این صورت سقف پیش‌فرض کتابخانه.
      '*': (req, fallback) => {
        if (isInternalCall(req)) return false
        return HTTP_RATE_LIMITS[authPathOf(req)] ?? fallback
      },
    },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === 'production',
    ...authIpOptions().advanced,
    // مسیرهایی که برنامه استفاده نمی‌کند و اثر جانبی دارند (مثل تغییر ایمیل بدون تأیید)
    disabledPaths: [
      '/change-email',
      '/update-user',
      '/link-social',
      '/link-social-account',
      '/send-verification-email',
      '/request-password-reset',
    ],
  },
  plugins: [nextCookies()],
})

let envChecked = false
function checkEnvOnce(): void {
  if (envChecked) return
  envChecked = true
  assertEnvConfigured()
}

/**
 * دسترسی اول به احراز هویت، پیکربندی محیط را بررسی می‌کند: در تولید با secret نمونه/ناقص
 * هیچ درخواستی پردازش نمی‌شود.
 */
export const auth = new Proxy(instance, {
  get(target, prop, receiver) {
    checkEnvOnce()
    return Reflect.get(target, prop, receiver)
  },
})

/** هدر درخواست جاری + نشانگر فراخوانی داخلی سرور (Server Action / صفحه) */
export async function internalAuthHeaders(): Promise<Headers> {
  const h = new Headers(await headers())
  h.set(INTERNAL_CALL_HEADER, '1')
  return h
}

export type AuthSession = typeof auth.$Infer.Session
