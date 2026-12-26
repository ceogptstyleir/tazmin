'use server'

import { eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { APIError } from 'better-auth/api'
import { auth, internalAuthHeaders } from '@/lib/auth'
import { requireContext, requireUser, setActiveOrgCookie } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import { db } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { toUserMessage, ValidationError } from '@/lib/errors'
import { registrationMode } from '@/lib/env'
import { clientIpKey, throttle } from '@/lib/throttle'
import {
  acceptInviteSchema,
  changePasswordSchema,
  loginSchema,
  newOrgSchema,
  registerOrgSchema,
  revokeSessionSchema,
  switchOrgSchema,
} from '@/lib/validation/schemas'
import { parseInput } from '@/lib/services/common'
import { acceptInvitation, peekInvitation, provisionOrganization, recordLoginAudit } from '@/lib/services/org'
import { revokeUserSession } from '@/lib/services/security'

export type AuthFormState = { error: string } | undefined

function field(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}

function auditIp(ip: string): string | null {
  return ip === 'unknown' ? null : ip
}

/** پیام امن برای خطاهای Better Auth */
function authErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof APIError) {
    const code = (error.body as { code?: string } | undefined)?.code
    if (code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') return 'این ایمیل قبلاً ثبت شده است؛ وارد شوید.'
    if (error.status === 429) return 'تلاش‌های شما بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.'
    if (error.status === 403) return 'برای این عملیات باید اخیراً وارد حساب شده باشید؛ دوباره وارد شوید.'
    if (error.status === 401 || error.status === 400) return fallback
  }
  return toUserMessage(error)
}

/**
 * ثبت‌نام: ساخت کاربر و مجموعه (یا پذیرش دعوت). اگر ساخت مجموعه/عضویت شکست بخورد،
 * کاربر تازه‌ساخته‌شده حذف می‌شود تا کاربر «یتیم» بدون مجموعه باقی نماند.
 */
export async function registerAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const inviteToken = field(formData, 'invite')
  // فرمِ حالت دعوت فیلد «نام مجموعه» را ندارد؛ رشتهٔ خالی مثل مقدار واردنشده رفتار می‌شود
  const parsed = registerOrgSchema.safeParse({
    name: field(formData, 'name'),
    email: field(formData, 'email'),
    password: field(formData, 'password'),
    orgName: field(formData, 'orgName').trim() || undefined,
    ...(inviteToken ? { invite: inviteToken } : {}),
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'اطلاعات واردشده معتبر نیست.' }
  const { name, email, password, orgName, invite } = parsed.data

  const ip = await clientIpKey()
  try {
    throttle(`register:email:${email}`, 3, 3600)
    throttle(`register:ip:${ip}`, 10, 3600)
  } catch (error) {
    return { error: toUserMessage(error) }
  }

  if (invite) {
    const preview = await peekInvitation(invite)
    if (!preview) return { error: 'لینک دعوت معتبر نیست یا منقضی شده است.' }
    if (preview.email !== email) {
      return { error: `این دعوت برای ایمیل ${preview.email} صادر شده است؛ با همان ایمیل ثبت‌نام کنید.` }
    }
  } else if (registrationMode() === 'invite') {
    return { error: 'ثبت‌نام در این سامانه فقط با دعوت یکی از مجموعه‌ها امکان‌پذیر است.' }
  }

  let userId = ''
  try {
    const result = await auth.api.signUpEmail({ body: { name, email, password }, headers: await internalAuthHeaders() })
    userId = result.user.id
    if (!userId) return { error: 'این ایمیل قبلاً ثبت شده است؛ وارد شوید.' }

    const activeOrgId = await db.transaction(async (tx) => {
      if (invite) return (await acceptInvitation(tx, { token: invite, userId, email })).orgId
      const { orgId } = await provisionOrganization(tx, { userId, orgName: orgName ?? name })
      return orgId
    })

    await setActiveOrgCookie(activeOrgId)
    await recordLoginAudit(userId, { ip: auditIp(ip) })
  } catch (error) {
    if (userId) {
      // جبران: کاربر ساخته شد ولی مجموعه/عضویت نه
      await db
        .delete(user)
        .where(eq(user.id, userId))
        .catch(() => undefined)
    }
    return { error: authErrorMessage(error, 'ثبت‌نام انجام نشد.') }
  }

  redirect('/app')
}

export async function loginAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = loginSchema.safeParse({ email: field(formData, 'email'), password: field(formData, 'password') })
  if (!parsed.success) return { error: 'ایمیل و رمز عبور را درست وارد کنید.' }
  const { email, password } = parsed.data

  // محدودسازی مبتنی بر ایمیل (مستقل از IP) + سقف مکمل مبتنی بر IP
  const ip = await clientIpKey()
  try {
    throttle(`login:email:${email}`, 10, 600)
    throttle(`login:ip:${ip}`, 60, 600)
  } catch (error) {
    return { error: toUserMessage(error) }
  }

  try {
    const result = await auth.api.signInEmail({ body: { email, password }, headers: await internalAuthHeaders() })
    await recordLoginAudit(result.user.id, { ip: auditIp(ip) })
  } catch (error) {
    if (error instanceof APIError && error.status === 429) {
      return { error: 'تلاش‌های ورود بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.' }
    }
    // جزئیات عمداً به کاربر نشان داده نمی‌شود؛ برای پایش تلاش‌های مشکوک در لاگ سرور ثبت می‌شود
    console.warn('[tazmin] login failed', { email, ip, status: error instanceof APIError ? error.status : 'error' })
    if (error instanceof APIError && (error.status === 401 || error.status === 400 || error.status === 403)) {
      return { error: 'ایمیل یا رمز عبور نادرست است.' }
    }
    return { error: toUserMessage(error) }
  }

  redirect('/app')
}

export async function logoutAction(): Promise<void> {
  try {
    await auth.api.signOut({ headers: await internalAuthHeaders() })
  } catch {
    // سشن نامعتبر است؛ خروج همچنان انجام می‌شود
  }
  redirect('/login')
}

/** کاربر واردشدهٔ فعلی یک دعوت را می‌پذیرد (بدون ثبت‌نام مجدد) */
export async function acceptInviteAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = acceptInviteSchema.safeParse({ token: field(formData, 'invite') })
  if (!parsed.success) return { error: 'لینک دعوت نامعتبر است.' }
  try {
    const me = await requireUser()
    throttle(`invite:${me.id}`, 10, 3600)
    const orgId = await db.transaction(async (tx) => {
      return (await acceptInvitation(tx, { token: parsed.data.token, userId: me.id, email: me.email })).orgId
    })
    await setActiveOrgCookie(orgId)
  } catch (error) {
    return { error: toUserMessage(error) }
  }
  redirect('/app')
}

/** تعویض رمز عبور؛ بقیهٔ نشست‌ها پس از موفقیت پایان می‌یابند */
export async function changePasswordAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const me = await requireUser()
    const body = parseInput(changePasswordSchema, input)
    throttle(`password:${me.id}`, 10, 3600)
    try {
      await auth.api.changePassword({
        body: { currentPassword: body.currentPassword, newPassword: body.newPassword, revokeOtherSessions: true },
        headers: await internalAuthHeaders(),
      })
    } catch (error) {
      if (error instanceof APIError && (error.status === 400 || error.status === 401)) {
        throw new ValidationError('رمز فعلی درست نیست.')
      }
      if (error instanceof APIError && error.status === 403) {
        throw new ValidationError('برای تعویض رمز باید اخیراً وارد شده باشید؛ دوباره وارد شوید.')
      }
      throw error
    }
    return undefined
  })
}

/** پایان یک نشست دیگر (نه نشست فعلی) — شناسه از کلاینت، توکن فقط در سرور */
export async function revokeSessionAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const me = await requireUser()
    const { sessionId } = parseInput(revokeSessionSchema, input)
    throttle(`session-revoke:${me.id}`, 20, 3600)
    const current = await auth.api.getSession({ headers: await internalAuthHeaders() })
    await revokeUserSession(me.id, current?.session?.id ?? null, sessionId)
    return undefined
  })
}

/** پایان همهٔ نشست‌های به‌جز فعلی */
export async function revokeOtherSessionsAction(): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const me = await requireUser()
    throttle(`session-revoke:${me.id}`, 20, 3600)
    try {
      await auth.api.revokeOtherSessions({ headers: await internalAuthHeaders() })
    } catch (error) {
      if (error instanceof APIError && error.status === 403) {
        throw new ValidationError('نشست شما معتبر نیست؛ دوباره وارد شوید.')
      }
      throw error
    }
    return undefined
  })
}

/** جابه‌جایی به مجموعهٔ دیگری که کاربر در آن عضو فعال است */
export async function switchOrgAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const { orgId } = parseInput(switchOrgSchema, input)
    const ctx = await requireContext()
    if (!ctx.orgs.some((org) => org.orgId === orgId)) throw new ValidationError('شما عضو این مجموعه نیستید.')
    await setActiveOrgCookie(orgId)
    return undefined
  })
}

/**
 * ساخت مجموعهٔ جدید توسط کاربر واردشده (بدون ثبت‌نام مجدد). کاربر مالک مجموعهٔ جدید می‌شود
 * و مجموعهٔ فعال او همان می‌شود.
 */
export async function createOrgAction(input: unknown): Promise<ActionResult<{ orgId: string }>> {
  return runAction(async () => {
    const me = await requireUser()
    const { orgName } = parseInput(newOrgSchema, input)
    const ip = await clientIpKey()
    throttle(`org-create:${me.id}`, 3, 86400)
    throttle(`org-create-ip:${ip}`, 10, 86400)
    const { orgId } = await db.transaction((tx) => provisionOrganization(tx, { userId: me.id, orgName }))
    await setActiveOrgCookie(orgId)
    return { orgId }
  })
}
