import 'server-only'

/**
 * محدودساز نرخ درون‌پردازه‌ای (پنجرهٔ ثابت).
 *
 * برنامه روی یک پردازه اجرا می‌شود؛ پس Map صادقانه‌ترین دامنه است. اگر روزی چند
 * پردازه شد، باید به یک انبار مشترک (Redis) منتقل شود وگرنه هر پردازه سهم کامل می‌دهد.
 */

export type RateLimitDecision = Readonly<{
  allowed: boolean
  limit: number
  remaining: number
  retryAfterSeconds: number
}>

type Window = { count: number; resetAt: number }

const MAX_TRACKED_WINDOWS = 20_000
const windows = new Map<string, Window>()

function dropExpired(now: number): void {
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key)
  }
}

export function consumeRateLimit(input: {
  key: string
  limit: number
  windowSeconds: number
  now?: number
}): RateLimitDecision {
  const { key, limit, windowSeconds } = input
  const now = input.now ?? Date.now()

  if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be a positive integer')
  if (!Number.isFinite(windowSeconds) || windowSeconds <= 0) throw new Error('windowSeconds must be positive')

  const existing = windows.get(key)
  const isLive = Boolean(existing && existing.resetAt > now)
  const window: Window = isLive && existing ? existing : { count: 0, resetAt: now + windowSeconds * 1000 }

  if (!isLive) {
    if (windows.size >= MAX_TRACKED_WINDOWS) dropExpired(now)
    windows.set(key, window)
  }

  const retryAfterSeconds = Math.max(1, Math.ceil((window.resetAt - now) / 1000))
  if (window.count >= limit) {
    return Object.freeze({ allowed: false, limit, remaining: 0, retryAfterSeconds })
  }

  window.count += 1
  return Object.freeze({ allowed: true, limit, remaining: limit - window.count, retryAfterSeconds })
}

/** فقط برای تست */
export function resetRateLimits(): void {
  windows.clear()
}
