import { toUserMessage } from '@/lib/errors'

/**
 * قرارداد نتیجهٔ Server Actionها: هر اکشن هرگز throw نمی‌کند؛ همیشه
 * { ok: true, data } یا { ok: false, error } برمی‌گرداند تا فرم‌ها بتوانند
 * پیام خطای امن را نشان دهند.
 */
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string }

export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn()
    return { ok: true, data }
  } catch (error) {
    return { ok: false, error: toUserMessage(error) }
  }
}
