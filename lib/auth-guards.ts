import 'server-only'
import { and, asc, eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { memberships, organizations } from '@/lib/db/schema'
import {
  permissionsForRole,
  type Permission,
  type Role,
} from '@/lib/domain'
import { ForbiddenError, UnauthorizedError } from '@/lib/errors'

/**
 * زمینهٔ درخواست: هویت و دسترسی‌ها فقط از سشن معتبر سرور + عضویت فعال دیتابیس
 * استخراج می‌شود. هیچ مقدار orgId/role از بدنهٔ درخواست پذیرفته نمی‌شود.
 */
export type SessionContext = {
  userId: string
  userName: string
  userEmail: string
  orgId: string
  orgName: string
  role: Role
  permissions: readonly Permission[]
  membershipId: string
}

export async function getSessionUser(): Promise<{ id: string; name: string; email: string } | null> {
  const session = await auth.api.getSession({ headers: await headers() })
  const user = session?.user
  if (!user?.id) return null
  return { id: user.id, name: user.name ?? '', email: user.email ?? '' }
}

/** زمینهٔ کامل کاربر (سشن + عضویت فعال). null یعنی وارد نشده یا عضو هیچ مجموعه‌ای نیست. */
export async function getSessionContext(): Promise<SessionContext | null> {
  const user = await getSessionUser()
  if (!user) return null

  const rows = await db
    .select({
      membershipId: memberships.id,
      orgId: memberships.orgId,
      role: memberships.role,
      extraPermissions: memberships.extraPermissions,
      orgName: organizations.name,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, user.id), eq(memberships.isActive, true)))
    .orderBy(asc(memberships.createdAt))
    .limit(1)

  const row = rows[0]
  if (!row) return null

  const base = permissionsForRole(row.role)
  const extra = (row.extraPermissions ?? []).filter((p): p is Permission => typeof p === 'string')
  const permissions = Array.from(new Set<Permission>([...base, ...extra]))

  return {
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    orgId: row.orgId,
    orgName: row.orgName,
    role: row.role,
    permissions,
    membershipId: row.membershipId,
  }
}

export async function requireUser(): Promise<{ id: string; name: string; email: string }> {
  const user = await getSessionUser()
  if (!user) throw new UnauthorizedError()
  return user
}

export async function requireContext(): Promise<SessionContext> {
  const ctx = await getSessionContext()
  if (!ctx) throw new UnauthorizedError()
  return ctx
}

export function hasPermission(ctx: SessionContext, permission: Permission): boolean {
  return ctx.permissions.includes(permission)
}

/** بررسی دسترسی در سرور — خطای ۴۰۳ در صورت نداشتن مجوز */
export async function requirePermission(permission: Permission): Promise<SessionContext> {
  const ctx = await requireContext()
  if (!hasPermission(ctx, permission)) throw new ForbiddenError()
  return ctx
}

/** برای مسیرهای صفحه: در صورت نبود دسترسی، کاربر را به داشبورد هدایت کن */
export async function requirePagePermission(permission: Permission): Promise<SessionContext> {
  const ctx = await requireContext()
  if (!hasPermission(ctx, permission)) throw new ForbiddenError()
  return ctx
}
