import 'server-only'
import { cache } from 'react'
import { and, asc, eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth, internalAuthHeaders } from '@/lib/auth'
import { db } from '@/lib/db'
import { memberships, organizations } from '@/lib/db/schema'
import { permissionsForRole, type Permission, type Role } from '@/lib/domain'
import { ForbiddenError, UnauthorizedError } from '@/lib/errors'

/**
 * زمینهٔ درخواست: هویت و دسترسی‌ها فقط از سشن معتبر سرور + عضویت فعال دیتابیس
 * استخراج می‌شود. هیچ مقدار orgId/role از بدنهٔ درخواست پذیرفته نمی‌شود.
 */
export type OrgMembership = {
  orgId: string
  orgName: string
  role: Role
  membershipId: string
}

export type SessionContext = {
  userId: string
  userName: string
  userEmail: string
  orgId: string
  orgName: string
  role: Role
  permissions: readonly Permission[]
  membershipId: string
  /** همهٔ مجموعه‌های فعال کاربر — برای جابه‌جایی بین مجموعه‌ها */
  orgs: readonly OrgMembership[]
}

/** نام کوکی مجموعهٔ فعال؛ فقط شناسه است و عضویت فعال هر بار در دیتابیس بررسی می‌شود */
export const ACTIVE_ORG_COOKIE = 'tazmin_active_org'

/** پارامتر داشبورد برای نمایش پیام «به این بخش دسترسی ندارید» */
export const FORBIDDEN_NOTICE_PARAM = 'forbidden'

/** ثبت مجموعهٔ فعال در کوکی httpOnly؛ عضویت فعال هر بار در دیتابیس بررسی می‌شود */
export async function setActiveOrgCookie(orgId: string): Promise<void> {
  const jar = await cookies()
  jar.set(ACTIVE_ORG_COOKIE, orgId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 365 * 24 * 60 * 60,
  })
}

export const getSessionUser = cache(async (): Promise<{ id: string; name: string; email: string } | null> => {
  // فراخوانی داخلی سرور: بیرون از سطل محدودسازی نرخ HTTP عمومی Better Auth
  const session = await auth.api.getSession({ headers: await internalAuthHeaders() })
  const user = session?.user
  if (!user?.id) return null
  return { id: user.id, name: user.name ?? '', email: user.email ?? '' }
})

/** همهٔ عضویت‌های فعال کاربر به ترتیب قدیم‌ترین */
const listUserOrgs = cache(async (userId: string): Promise<OrgMembership[]> => {
  const rows = await db
    .select({
      membershipId: memberships.id,
      orgId: memberships.orgId,
      role: memberships.role,
      orgName: organizations.name,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), eq(memberships.isActive, true)))
    .orderBy(asc(memberships.createdAt))
  return rows
})

/** زمینهٔ کامل کاربر (سشن + عضویت فعال). null یعنی وارد نشده یا عضو هیچ مجموعه‌ای نیست. */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  const user = await getSessionUser()
  if (!user) return null

  const orgs = await listUserOrgs(user.id)
  if (orgs.length === 0) return null

  // مجموعهٔ انتخاب‌شدهٔ کاربر (کوکی) اگر هنوز عضو فعال آن باشد؛ وگرنه قدیم‌ترین عضویت
  const preferred = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value
  const row = orgs.find((o) => o.orgId === preferred) ?? orgs[0]!
  const permissions = Array.from(new Set<Permission>(permissionsForRole(row.role)))

  return {
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    orgId: row.orgId,
    orgName: row.orgName,
    role: row.role,
    permissions,
    membershipId: row.membershipId,
    orgs,
  }
})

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

/**
 * بررسی مجوز در لایهٔ سرویس — دفاع در عمق. Server Actionها هم قبل از فراخوانی سرویس بررسی می‌کنند؛
 * این بررسی تضمین می‌کند هیچ مسیر فراخوانی تازه‌ای نتواند از کنار مجوز عبور کند.
 */
export function assertPermission(ctx: SessionContext, permission: Permission): void {
  if (!hasPermission(ctx, permission)) throw new ForbiddenError()
}

/** بررسی دسترسی در سرور — خطای ۴۰۳ در صورت نداشتن مجوز */
export async function requirePermission(permission: Permission): Promise<SessionContext> {
  const ctx = await requireContext()
  if (!hasPermission(ctx, permission)) throw new ForbiddenError()
  return ctx
}

/** برای مسیرهای صفحه: بدون نشست → ورود؛ بدون عضویت فعال → داشبورد (پیام «بدون مجموعه»)؛ بدون مجوز → داشبورد با پیام */
export async function requirePagePermission(permission: Permission): Promise<SessionContext> {
  const ctx = await getSessionContext()
  if (!ctx) {
    const user = await getSessionUser()
    redirect(user ? '/app' : '/login')
  }
  if (!hasPermission(ctx, permission)) redirect(`/app?${FORBIDDEN_NOTICE_PARAM}=1`)
  return ctx
}
