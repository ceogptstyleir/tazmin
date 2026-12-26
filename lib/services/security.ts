import 'server-only'
import { and, desc, eq, gt } from 'drizzle-orm'
import { auth, internalAuthHeaders } from '@/lib/auth'
import { db } from '@/lib/db'
import { session } from '@/lib/db/schema'
import { NotFoundError, ValidationError } from '@/lib/errors'

export type UserSessionRow = {
  id: string
  createdAt: Date
  expiresAt: Date
  ipAddress: string | null
  userAgent: string | null
  current: boolean
}

/**
 * نشست‌های فعال کاربر، بدون توکن. توکن نشست یک اعتبارنامهٔ ورود است و هرگز
 * به کلاینت (حتی در payload صفحه) فرستاده نمی‌شود.
 */
export async function listUserSessions(userId: string, currentSessionId: string | null): Promise<UserSessionRow[]> {
  const rows = await db
    .select({
      id: session.id,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
    })
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.createdAt))
  return rows.map((row) => ({ ...row, current: row.id === currentSessionId }))
}

/** نشست‌های فعال کاربر جاری؛ نشست فعلی علامت‌گذاری می‌شود */
export async function listCurrentUserSessions(userId: string): Promise<UserSessionRow[]> {
  const current = await auth.api.getSession({ headers: await internalAuthHeaders() })
  return listUserSessions(userId, current?.session?.id ?? null)
}

/**
 * پایان یک نشست دیگرِ همین کاربر. شناسه از کلاینت می‌آید اما توکن فقط در سرور
 * از دیتابیس خوانده می‌شود؛ مالکیت نشست هم پیش از هر کاری بررسی می‌شود.
 */
export async function revokeUserSession(
  userId: string,
  currentSessionId: string | null,
  sessionId: string,
): Promise<void> {
  if (sessionId === currentSessionId) {
    throw new ValidationError('نشست فعلی را نمی‌توانید پایان دهید؛ برای خروج از «خروج از حساب» استفاده کنید.')
  }
  const rows = await db
    .select({ token: session.token })
    .from(session)
    .where(and(eq(session.userId, userId), eq(session.id, sessionId)))
    .limit(1)
  const row = rows[0]
  if (!row) throw new NotFoundError('نشست پیدا نشد یا قبلاً پایان یافته است.')
  await auth.api.revokeSession({ body: { token: row.token }, headers: await internalAuthHeaders() })
}
