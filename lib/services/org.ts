import 'server-only'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts, auditLogs, memberships, organizations, user } from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { defaultOrgSettings, type Role } from '@/lib/domain'
import { seedChartOfAccounts } from '@/lib/accounting/ledger'
import { parseInput } from '@/lib/services/common'
import {
  createMemberSchema,
  createMoneyAccountSchema,
  orgSettingsSchema,
  updateMemberSchema,
} from '@/lib/validation/schemas'
import type { DbTx } from '@/lib/db'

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
        settings: { ...defaultOrgSettings, ...(org.settings ?? {}), rounding: input.rounding, printFooter: input.printFooter },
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

export async function addMember(ctx: SessionContext, rawInput: unknown): Promise<void> {
  const input = parseInput(createMemberSchema, rawInput)
  if (input.role === 'owner') throw new ValidationError('نقش مالک فقط یک نفر است و قابل واگذاری از این مسیر نیست.')

  await db.transaction(async (tx) => {
    const users = await tx.select({ id: user.id }).from(user).where(eq(user.email, input.email)).limit(1)
    const target = users[0]
    if (!target) {
      throw new ValidationError('کاربری با این ایمیل ثبت‌نام نکرده است. ابتدا از او بخواهید حساب بسازد.')
    }
    const existing = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.userId, target.id)))
      .limit(1)
    if (existing[0]) throw new ConflictError('این کاربر از قبل عضو مجموعه است.')

    await tx.insert(memberships).values({
      id: crypto.randomUUID(),
      orgId: ctx.orgId,
      userId: target.id,
      role: input.role,
      isActive: true,
    })
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'member.add',
      entityType: 'membership',
      entityId: target.id,
      summary: `افزودن کاربر ${input.email} با نقش ${input.role}`,
    })
  })
}

export async function updateMember(ctx: SessionContext, rawInput: unknown): Promise<void> {
  const input = parseInput(updateMemberSchema, rawInput)

  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.id, input.membershipId)))
      .limit(1)
    const member = rows[0]
    if (!member) throw new NotFoundError('عضو پیدا نشد.')
    if (member.role === 'owner') throw new ForbiddenError('نقش مالک قابل تغییر نیست.')
    if (input.role === 'owner') throw new ValidationError('نقش مالک قابل واگذاری نیست.')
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
      summary: `تغییر دسترسی عضو به نقش ${input.role}${input.isActive ? '' : ' (غیرفعال)'}`,
    })
  })
}

/** افزودن صندوق/بانک جدید — کد حساب بعدی به صورت خودکار */
export async function createMoneyAccount(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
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
