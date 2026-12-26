import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, asc, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts, auditLogs, invitations, memberships, organizations, user } from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { defaultOrgSettings, roleLabels } from '@/lib/domain'
import { todayISO } from '@/lib/dates'
import { TOKEN_RE } from '@/lib/validation/schemas'
import { seedChartOfAccounts } from '@/lib/accounting/ledger'
import { hashToken, parseInput } from '@/lib/services/common'
import {
  createMoneyAccountSchema,
  inviteMemberSchema,
  orgSettingsSchema,
  periodLockSchema,
  transferOwnershipSchema,
  updateMemberSchema,
} from '@/lib/validation/schemas'
import type { DbOrTx, DbTx } from '@/lib/db'
import type { InvitableRole, Role } from '@/lib/domain'
import { assertPermission } from '@/lib/auth-guards'

/** اعتبار لینک دعوت (روز) */
export const INVITE_TTL_DAYS = 7

/** ساخت مجموعهٔ جدید + عضویت مالک + دفتر حساب‌های پیش‌فرض (اتمیک) */
export async function provisionOrganization(
  tx: DbTx,
  input: { userId: string; orgName: string },
): Promise<{ orgId: string }> {
  const orgId = crypto.randomUUID()
  await tx.insert(organizations).values({
    id: orgId,
    name: input.orgName,
    settings: defaultOrgSettings,
  })
  await tx.insert(memberships).values({
    id: crypto.randomUUID(),
    orgId,
    userId: input.userId,
    role: 'owner',
    isActive: true,
  })
  await seedChartOfAccounts(tx, orgId)
  await writeAudit(tx, {
    orgId,
    userId: input.userId,
    action: 'org.create',
    entityType: 'organization',
    entityId: orgId,
    summary: `ایجاد مجموعه «${input.orgName}»`,
  })
  return { orgId }
}

export async function updateOrgSettings(ctx: SessionContext, rawInput: unknown): Promise<void> {
  assertPermission(ctx, 'settings.manage')
  const input = parseInput(orgSettingsSchema, rawInput)
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(organizations).where(eq(organizations.id, ctx.orgId)).limit(1)
    const org = rows[0]
    if (!org) throw new NotFoundError('مجموعه پیدا نشد.')
    await tx
      .update(organizations)
      .set({
        name: input.name,
        phone: input.phone || null,
        address: input.address || null,
        settings: {
          ...defaultOrgSettings,
          ...(org.settings ?? {}),
          rounding: input.rounding,
          printFooter: input.printFooter,
        },
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, ctx.orgId))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'org.settings',
      entityType: 'organization',
      entityId: ctx.orgId,
      summary: 'به‌روزرسانی تنظیمات مجموعه',
    })
  })
}

/**
 * قفل دورهٔ مالی: اسناد با تاریخ ≤ closedBefore دیگر ثبت/ابطال نمی‌شوند (در postJournalEntry بررسی می‌شود).
 * null یعنی برداشتن قفل. بازهٔ آینده قابل قفل نیست.
 */
export async function setPeriodLock(ctx: SessionContext, rawInput: unknown): Promise<{ closedBefore: string | null }> {
  assertPermission(ctx, 'settings.manage')
  const input = parseInput(periodLockSchema, rawInput)
  const today = todayISO()
  if (input.closedBefore && input.closedBefore >= today) {
    throw new ValidationError('تاریخ قفل دوره باید قبل از امروز باشد.')
  }
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(organizations).where(eq(organizations.id, ctx.orgId)).limit(1)
    const org = rows[0]
    if (!org) throw new NotFoundError('مجموعه پیدا نشد.')
    const settings = { ...defaultOrgSettings, ...(org.settings ?? {}) }
    if (input.closedBefore) settings.closedBefore = input.closedBefore
    else delete settings.closedBefore
    await tx.update(organizations).set({ settings, updatedAt: new Date() }).where(eq(organizations.id, ctx.orgId))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'org.period_lock',
      entityType: 'organization',
      entityId: ctx.orgId,
      summary: input.closedBefore ? `قفل دورهٔ مالی تا تاریخ ${input.closedBefore}` : 'برداشتن قفل دورهٔ مالی',
    })
  })
  return { closedBefore: input.closedBefore }
}

export type MemberRow = {
  membershipId: string
  userId: string
  name: string
  email: string
  role: Role
  isActive: boolean
  createdAt: Date
}

export async function listMembers(orgId: string): Promise<MemberRow[]> {
  const rows = await db
    .select({
      membershipId: memberships.id,
      userId: memberships.userId,
      name: user.name,
      email: user.email,
      role: memberships.role,
      isActive: memberships.isActive,
      createdAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .where(eq(memberships.orgId, orgId))
    .orderBy(asc(memberships.createdAt))
  return rows
}

/** افزودن عضویت یک کاربر ثبت‌نام‌شده به مجموعه (بدون دعوت) — داخل تراکنش */
async function addMembership(
  tx: DbTx,
  input: {
    orgId: string
    actorUserId: string
    targetUserId: string
    role: InvitableRole
    email: string
    action: 'member.add' | 'member.invite_accept'
  },
): Promise<string> {
  const existing = await tx
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, input.orgId), eq(memberships.userId, input.targetUserId)))
    .limit(1)
    .for('update')
  const current = existing[0]
  if (current?.isActive) throw new ConflictError('این کاربر از قبل عضو فعال مجموعه است.')

  const membershipId = current?.id ?? crypto.randomUUID()
  if (current) {
    // عضویت قبلاً غیرفعال شده است؛ با نقش جدید دوباره فعال می‌شود
    await tx.update(memberships).set({ role: input.role, isActive: true }).where(eq(memberships.id, membershipId))
  } else {
    await tx.insert(memberships).values({
      id: membershipId,
      orgId: input.orgId,
      userId: input.targetUserId,
      role: input.role,
      isActive: true,
    })
  }
  await writeAudit(tx, {
    orgId: input.orgId,
    userId: input.actorUserId,
    action: input.action,
    entityType: 'membership',
    entityId: membershipId,
    summary: `افزودن کاربر ${input.email} با نقش ${roleLabels[input.role]}`,
  })
  return membershipId
}

export type InviteResult = { mode: 'added'; membershipId: string } | { mode: 'invited'; token: string; email: string }

/**
 * دعوت کاربر: اگر ایمیل قبلاً ثبت‌نام کرده باشد مستقیماً عضو می‌شود؛ وگرنه لینک دعوت
 * (توکن خام فقط یک بار برمی‌گردد) ساخته می‌شود تا از `/register?invite=<token>` ثبت‌نام کند.
 */
export async function inviteMember(ctx: SessionContext, rawInput: unknown): Promise<InviteResult> {
  assertPermission(ctx, 'users.manage')
  const input = parseInput(inviteMemberSchema, rawInput)

  return db.transaction(async (tx) => {
    const users = await tx.select({ id: user.id }).from(user).where(eq(user.email, input.email)).limit(1)
    const target = users[0]
    if (target) {
      const membershipId = await addMembership(tx, {
        orgId: ctx.orgId,
        actorUserId: ctx.userId,
        targetUserId: target.id,
        role: input.role,
        email: input.email,
        action: 'member.add',
      })
      return { mode: 'added', membershipId }
    }

    // دعوت‌های قبلی معلق برای همین ایمیل باطل می‌شوند
    await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invitations.orgId, ctx.orgId), eq(invitations.email, input.email), isNull(invitations.acceptedAt)))

    const raw = randomBytes(24).toString('base64url')
    await tx.insert(invitations).values({
      id: crypto.randomUUID(),
      orgId: ctx.orgId,
      email: input.email,
      role: input.role,
      tokenHash: hashToken(raw),
      invitedBy: ctx.userId,
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
    })
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'member.invite',
      entityType: 'invitation',
      summary: `دعوت ${input.email} با نقش ${roleLabels[input.role]}`,
    })
    return { mode: 'invited', token: raw, email: input.email }
  })
}

export type InvitationRow = { id: string; email: string; role: InvitableRole; expiresAt: Date; createdAt: Date }

/** دعوت‌های معلق و منقضی‌نشدهٔ مجموعه */
export async function listInvitations(orgId: string): Promise<InvitationRow[]> {
  return db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      createdAt: invitations.createdAt,
    })
    .from(invitations)
    .where(and(eq(invitations.orgId, orgId), isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
    .orderBy(desc(invitations.createdAt))
}

/** لغو دعوت (لینک از آن پس معتبر نیست) */
export async function revokeInvitation(ctx: SessionContext, invitationId: string): Promise<void> {
  assertPermission(ctx, 'users.manage')
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: invitations.id, email: invitations.email })
      .from(invitations)
      .where(and(eq(invitations.orgId, ctx.orgId), eq(invitations.id, invitationId)))
      .limit(1)
    const invite = rows[0]
    if (!invite) throw new NotFoundError('دعوت پیدا نشد.')
    await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, invite.id))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'member.invite_revoke',
      entityType: 'invitation',
      entityId: invite.id,
      summary: `لغو دعوت ${invite.email}`,
    })
  })
}

export type InvitationPreview = { orgId: string; orgName: string; email: string; role: InvitableRole }

async function findValidInvitation(conn: DbOrTx, token: string) {
  if (!TOKEN_RE.test(token)) return null
  const rows = await conn
    .select({
      id: invitations.id,
      orgId: invitations.orgId,
      orgName: organizations.name,
      email: invitations.email,
      role: invitations.role,
    })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.orgId))
    .where(
      and(
        eq(invitations.tokenHash, hashToken(token)),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .limit(1)
  return rows[0] ?? null
}

/** پیش‌نمایش دعوت برای صفحهٔ ثبت‌نام (بدون مصرف‌کردن) */
export async function peekInvitation(token: string): Promise<InvitationPreview | null> {
  const row = await findValidInvitation(db, token)
  if (!row) return null
  return { orgId: row.orgId, orgName: row.orgName, email: row.email, role: row.role }
}

/** پذیرش دعوت در همان تراکنش ثبت‌نام/ورود — ایمیل کاربر باید با ایمیل دعوت یکی باشد */
export async function acceptInvitation(
  tx: DbTx,
  input: { token: string; userId: string; email: string },
): Promise<{ orgId: string }> {
  const row = await findValidInvitation(tx, input.token)
  if (!row) throw new ValidationError('لینک دعوت معتبر نیست یا منقضی شده است.')
  if (row.email.toLowerCase() !== input.email.trim().toLowerCase()) {
    throw new ValidationError('این دعوت برای ایمیل دیگری صادر شده است.')
  }
  await addMembership(tx, {
    orgId: row.orgId,
    actorUserId: input.userId,
    targetUserId: input.userId,
    role: row.role,
    email: input.email,
    action: 'member.invite_accept',
  })
  await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, row.id))
  return { orgId: row.orgId }
}

export async function updateMember(ctx: SessionContext, rawInput: unknown): Promise<void> {
  assertPermission(ctx, 'users.manage')
  const input = parseInput(updateMemberSchema, rawInput)

  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.id, input.membershipId)))
      .limit(1)
    const member = rows[0]
    if (!member) throw new NotFoundError('عضو پیدا نشد.')
    if (member.role === 'owner')
      throw new ForbiddenError('نقش مالک قابل تغییر نیست؛ برای واگذاری از «انتقال مالکیت» استفاده کنید.')
    if (member.userId === ctx.userId && !input.isActive) {
      throw new ValidationError('نمی‌توانید عضویت خودتان را غیرفعال کنید.')
    }

    await tx
      .update(memberships)
      .set({ role: input.role, isActive: input.isActive })
      .where(eq(memberships.id, member.id))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'member.update',
      entityType: 'membership',
      entityId: member.id,
      summary: `تغییر دسترسی عضو به نقش ${roleLabels[input.role]}${input.isActive ? '' : ' (غیرفعال)'}`,
    })
  })
}

/**
 * انتقال مالکیت مجموعه: فقط مالک فعلی، به عضو فعال دیگر. مالک قبلی «مدیر» می‌شود
 * تا بتواند بعداً عضویت خودش را غیرفعال کند.
 */
export async function transferOwnership(ctx: SessionContext, rawInput: unknown): Promise<void> {
  assertPermission(ctx, 'users.manage')
  const input = parseInput(transferOwnershipSchema, rawInput)
  if (ctx.role !== 'owner') throw new ForbiddenError('فقط مالک مجموعه می‌تواند مالکیت را واگذار کند.')

  await db.transaction(async (tx) => {
    // هر دو ردیف قفل می‌شوند و نقش مالک دوباره از دیتابیس بررسی می‌شود (دو واگذاری هم‌زمان ممکن نیست)
    const rows = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, ctx.orgId), inArray(memberships.id, [ctx.membershipId, input.membershipId])))
      .for('update')
    const actor = rows.find((row) => row.id === ctx.membershipId)
    if (!actor || actor.role !== 'owner') throw new ForbiddenError('فقط مالک مجموعه می‌تواند مالکیت را واگذار کند.')
    const member = rows.find((row) => row.id === input.membershipId)
    if (!member) throw new NotFoundError('عضو پیدا نشد.')
    if (member.userId === ctx.userId) throw new ValidationError('مالکیت به خودتان قابل واگذاری نیست.')
    if (!member.isActive) throw new ValidationError('ابتدا عضو را فعال کنید.')

    const names = await tx.select({ name: user.name }).from(user).where(eq(user.id, member.userId)).limit(1)
    const targetName = names[0]?.name ?? ''

    await tx.update(memberships).set({ role: 'owner' }).where(eq(memberships.id, member.id))
    await tx.update(memberships).set({ role: 'admin' }).where(eq(memberships.id, ctx.membershipId))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'org.transfer_owner',
      entityType: 'organization',
      entityId: ctx.orgId,
      summary: `انتقال مالکیت مجموعه به ${targetName}`,
    })
  })
}

/** افزودن صندوق/بانک جدید — کد حساب بعدی به صورت خودکار */
export async function createMoneyAccount(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  assertPermission(ctx, 'settings.manage')
  const input = parseInput(createMoneyAccountSchema, rawInput)

  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ code: accounts.code })
      .from(accounts)
      .where(and(eq(accounts.orgId, ctx.orgId), eq(accounts.subtype, input.subtype)))
    const base = input.subtype === 'cash' ? 1010 : 1020
    const used = new Set(rows.map((r) => r.code))
    let code = ''
    for (let i = 1; i <= 99; i++) {
      const candidate = String(base + i)
      if (!used.has(candidate)) {
        code = candidate
        break
      }
    }
    if (!code) throw new ConflictError('حداکثر تعداد حساب‌های این نوع تکمیل است.')

    const id = crypto.randomUUID()
    await tx.insert(accounts).values({
      id,
      orgId: ctx.orgId,
      code,
      name: input.name,
      type: 'asset',
      subtype: input.subtype,
      isMoney: true,
      isSystem: false,
      isActive: true,
    })
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'account.create',
      entityType: 'account',
      entityId: id,
      summary: `ایجاد حساب ${input.subtype === 'cash' ? 'صندوق' : 'بانک'} «${input.name}»`,
    })
    return { id }
  })
}

export type MoneyAccountRow = { id: string; code: string; name: string; subtype: 'cash' | 'bank'; isSystem: boolean }

export async function listMoneyAccounts(orgId: string): Promise<MoneyAccountRow[]> {
  const rows = await db
    .select({
      id: accounts.id,
      code: accounts.code,
      name: accounts.name,
      subtype: accounts.subtype,
      isSystem: accounts.isSystem,
    })
    .from(accounts)
    .where(and(eq(accounts.orgId, orgId), eq(accounts.isMoney, true), eq(accounts.isActive, true)))
    .orderBy(asc(accounts.code))
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    subtype: r.subtype === 'cash' ? 'cash' : 'bank',
    isSystem: r.isSystem,
  }))
}

export type AuditRow = {
  id: string
  userName: string | null
  action: string
  entityType: string
  summary: string
  createdAt: Date
}

export async function listAuditLogs(orgId: string, limit = 100): Promise<AuditRow[]> {
  const rows = await db
    .select({
      id: auditLogs.id,
      userName: user.name,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      summary: auditLogs.summary,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(user, eq(user.id, auditLogs.userId))
    .where(eq(auditLogs.orgId, orgId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit)
  return rows
}

export async function countMembers(orgId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<string>`count(*)` })
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.isActive, true)))
  return Number(rows[0]?.n ?? 0)
}

/** ثبت ورود موفق در رویدادنگارِ مجموعه‌ای که کاربر بعد از ورود می‌بیند */
export async function recordLoginAudit(userId: string, meta: { ip: string | null }): Promise<void> {
  const rows = await db
    .select({ orgId: memberships.orgId })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.isActive, true)))
    .orderBy(asc(memberships.createdAt))
    .limit(1)
  const orgId = rows[0]?.orgId
  if (!orgId) return
  await db.transaction(async (tx) => {
    await writeAudit(tx, {
      orgId,
      userId,
      action: 'auth.login',
      entityType: 'user',
      entityId: userId,
      summary: 'ورود موفق به حساب',
      meta,
    })
  })
}
