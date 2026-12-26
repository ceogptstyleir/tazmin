import 'server-only'
import { headers } from 'next/headers'
import { getIP } from 'better-auth/api'
import { authIpOptions } from '@/lib/env'
import { TooManyRequestsError } from '@/lib/errors'
import { toPersianDigits } from '@/lib/money'
import { consumeRateLimit } from '@/lib/rate-limit'

/**
 * محدودسازی نرخ درون‌پردازه‌ای برای عملیات حساس (ورود، ثبت‌نام، اشتراک، ابطال، ...).
 * کلید معمولاً «عمل + ایمیل/کاربر» است تا مستقل از IP باشد؛ سقف مکمل مبتنی بر IP هم
 * اعمال می‌شود. در استقرار چندنمونه‌ای باید به یک انبار مشترک (Redis) منتقل شود.
 */
export function throttle(key: string, limit: number, windowSeconds: number): void {
  const decision = consumeRateLimit({ key, limit, windowSeconds })
  if (!decision.allowed) {
    const seconds = toPersianDigits(decision.retryAfterSeconds)
    throw new TooManyRequestsError(`تلاش‌های شما بیش از حد مجاز بود؛ حدود ${seconds} ثانیه دیگر دوباره تلاش کنید.`)
  }
}

/**
 * IP کلاینت برای کلید ثانویهٔ محدودسازی نرخ — با همان منطق Better Auth (پراکسی‌های معتبر
 * در TRUSTED_PROXIES). وقتی IP قابل اعتمادی حل نشود «unknown» است؛ کلیدهای مبتنی بر ایمیل/کاربر
 * همچنان مستقل از آن کار می‌کنند.
 */
export async function clientIpKey(): Promise<string> {
  const ip = getIP(await headers(), authIpOptions())
  return ip ?? 'unknown'
}

/** کلید نرمال‌شده برای ایمیل */
export function emailKey(email: string): string {
  return email.trim().toLowerCase()
}
