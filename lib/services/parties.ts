import 'server-only'
import { and, asc, desc, eq, like, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { journalEntries, journalLines, parties, products, type Party, type Product } from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { hasPermission, assertPermission } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { partyAccountKey } from '@/lib/accounting/chart'
import { openingBalancePosting } from '@/lib/accounting/postings'
import { postJournalEntry } from '@/lib/accounting/ledger'
import { todayISO } from '@/lib/dates'
import { parseInput } from '@/lib/services/common'
import type { PartyKind } from '@/lib/domain'
import { pageBounds, pageResult, type PageInput, type PageResult } from '@/lib/pagination'
import { partyInputSchema, productInputSchema } from '@/lib/validation/schemas'
import type { PartyInput, ProductInput } from '@/lib/validation/schemas'

/* ────────────────────────── طرف‌حساب‌ها ────────────────────────── */

export async function createParty(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  assertPermission(ctx, 'parties.manage')
  const input = parseInput(partyInputSchema, rawInput) as PartyInput
  // ماندهٔ اولیه یک سند دفتر کل است؛ ثبتش به مجوز مالی نیاز دارد
  if (input.openingBalance !== 0 && !hasPermission(ctx, 'finance.create')) {
    throw new ForbiddenError('ثبت ماندهٔ اولیه به مجوز ثبت اسناد مالی نیاز دارد.')
  }

  return db.transaction(async (tx) => {
    const id = crypto.randomUUID()
    await tx.insert(parties).values({
      id,
      orgId: ctx.orgId,
      kind: input.kind,
      name: input.name,
      phone: input.phone || null,
      nationalId: input.nationalId || null,
      address: input.address || null,
      note: input.note || null,
      openingBalance: input.openingBalance,
    })

    if (input.openingBalance !== 0) {
      const lines = openingBalancePosting({
        partyId: id,
        partyAccountKey: partyAccountKey(input.kind),
        balance: input.openingBalance,
      })
      await postJournalEntry(tx, {
        orgId: ctx.orgId,
        userId: ctx.userId,
        type: 'opening',
        date: todayISO(),
        description: `ماندهٔ اولیه ${input.name}`,
        refType: 'party',
        refId: id,
        lines,
      })
    }

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'party.create',
      entityType: 'party',
      entityId: id,
      summary: `ایجاد ${input.kind === 'customer' ? 'مشتری' : input.kind === 'supplier' ? 'فروشنده' : input.kind === 'partner' ? 'شریک' : 'طرف‌حساب'} «${input.name}»`,
    })

    return { id }
  })
}

/**
 * ویرایش اطلاعات هویتی؛ ماندهٔ اولیه پس از ثبت تغییرناپذیر است (سند مالی).
 * نوع طرف‌حساب بعد از ثبت اولین سند دفتر کل قابل تغییر نیست، چون تاریخچهٔ حساب بین
 * «دریافتی/پرداختنی/شرکا» جابه‌جا می‌شد.
 */
export async function updateParty(ctx: SessionContext, partyId: string, rawInput: unknown): Promise<void> {
  assertPermission(ctx, 'parties.manage')
  const input = parseInput(partyInputSchema, rawInput) as PartyInput
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(parties)
      .where(and(eq(parties.orgId, ctx.orgId), eq(parties.id, partyId)))
      .for('update')
    const party = rows[0]
    if (!party) throw new NotFoundError('طرف‌حساب پیدا نشد.')

    if (input.kind !== party.kind) {
      const posted = await tx
        .select({ id: journalLines.id })
        .from(journalLines)
        .where(and(eq(journalLines.orgId, ctx.orgId), eq(journalLines.partyId, party.id)))
        .limit(1)
      if (posted[0]) throw new ValidationError('این طرف‌حساب سند مالی دارد و نوعش قابل تغییر نیست.')
    }

    await tx
      .update(parties)
      .set({
        kind: input.kind,
        name: input.name,
        phone: input.phone || null,
        nationalId: input.nationalId || null,
        address: input.address || null,
        note: input.note || null,
        updatedAt: new Date(),
      })
      .where(eq(parties.id, party.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'party.update',
      entityType: 'party',
      entityId: party.id,
      summary: `ویرایش طرف‌حساب «${input.name}»`,
    })
  })
}

export async function setPartyActive(ctx: SessionContext, partyId: string, isActive: boolean): Promise<void> {
  assertPermission(ctx, 'parties.manage')
  if (typeof isActive !== 'boolean') throw new ValidationError('مقدار «فعال» نامعتبر است.')
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: parties.id, name: parties.name })
      .from(parties)
      .where(and(eq(parties.orgId, ctx.orgId), eq(parties.id, partyId)))
      .limit(1)
    if (!rows[0]) throw new NotFoundError('طرف‌حساب پیدا نشد.')
    await tx.update(parties).set({ isActive, updatedAt: new Date() }).where(eq(parties.id, partyId))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: isActive ? 'party.activate' : 'party.deactivate',
      entityType: 'party',
      entityId: partyId,
      summary: `${isActive ? 'فعال‌سازی' : 'غیرفعال‌سازی'} «${rows[0].name}»`,
    })
  })
}

export type PartyRow = Party & { net: number }

export async function listParties(
  orgId: string,
  filters: { kind?: PartyKind; q?: string; onlyActive?: boolean } = {},
): Promise<PartyRow[]> {
  const rows = await partiesQuery(orgId, filters).limit(500)
  return rows.map((r) => ({ ...r.party, net: Number(r.net) }))
}

/** فهرست صفحه‌بندی‌شدهٔ طرف‌حساب‌ها برای صفحهٔ مدیریت */
export async function listPartiesPage(
  orgId: string,
  filters: { kind?: PartyKind; q?: string; onlyActive?: boolean } & PageInput = {},
): Promise<PageResult<PartyRow>> {
  const bounds = pageBounds(filters)
  const conditions = partyConditions(orgId, filters)
  const [rows, totals] = await Promise.all([
    partiesQuery(orgId, filters).limit(bounds.limit).offset(bounds.offset),
    db
      .select({ total: sql<string>`count(*)` })
      .from(parties)
      .where(and(...conditions)),
  ])
  return pageResult(
    rows.map((r) => ({ ...r.party, net: Number(r.net) })),
    Number(totals[0]?.total ?? 0),
    bounds,
  )
}

function partyConditions(orgId: string, filters: { kind?: PartyKind; q?: string; onlyActive?: boolean }) {
  const conditions = [eq(parties.orgId, orgId)]
  if (filters.kind) conditions.push(eq(parties.kind, filters.kind))
  if (filters.onlyActive) conditions.push(eq(parties.isActive, true))
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`
    const search = or(like(parties.name, term), like(parties.phone, term))
    if (search) conditions.push(search)
  }
  return conditions
}

/**
 * ماندهٔ هر طرف‌حساب (بدهکار منهای بستانکار) با JOIN و تجمیع محاسبه می‌شود، نه با زیرکوئریِ دست‌نویس.
 * دلیل: دراپل در کوئری تک‌جدولی ستون‌ها را بدون نام جدول رندر می‌کند؛ در زیرکوئریِ correlated
 * `` `orgId` = `orgId` `` به جدول داخلی (journal_lines) گره می‌خورد و مانده همیشه صفر می‌شد.
 */
function partiesQuery(orgId: string, filters: { kind?: PartyKind; q?: string; onlyActive?: boolean }) {
  return db
    .select({
      party: parties,
      net: sql<string>`coalesce(sum(${journalLines.debit} - ${journalLines.credit}), 0)`,
    })
    .from(parties)
    .leftJoin(journalLines, and(eq(journalLines.partyId, parties.id), eq(journalLines.orgId, parties.orgId)))
    .where(and(...partyConditions(orgId, filters)))
    .groupBy(parties.id)
    .orderBy(asc(parties.name))
}

export async function getParty(orgId: string, partyId: string): Promise<Party | null> {
  const rows = await db
    .select()
    .from(parties)
    .where(and(eq(parties.orgId, orgId), eq(parties.id, partyId)))
    .limit(1)
  return rows[0] ?? null
}

export type StatementLine = {
  entryId: string
  date: string
  entryNumber: number
  type: string
  description: string
  debit: number
  credit: number
  net: number
  running: number
}

export type PartyStatement = {
  party: Party
  opening: number
  lines: StatementLine[]
  closing: number
  totalDebit: number
  totalCredit: number
}

/**
 * صورتحساب طرف‌حساب: ماندهٔ ابتدای دوره + گردش بدهکار/بستانکار + ماندهٔ جاری.
 * علامت خالص = بدهکار منهای بستانکار (مشتری: مثبت = بدهکار به ما).
 * ماندهٔ ابتدا در SQL محاسبه می‌شود و فقط خطوط بازه خوانده می‌شوند.
 */
export async function getPartyStatement(
  orgId: string,
  partyId: string,
  range: { from?: string; to?: string } = {},
): Promise<PartyStatement | null> {
  const party = await getParty(orgId, partyId)
  if (!party) return null

  const scope = [eq(journalLines.orgId, orgId), eq(journalLines.partyId, partyId)]
  const openingRows = range.from
    ? await db
        .select({ opening: sql<string>`coalesce(sum(${journalLines.debit} - ${journalLines.credit}), 0)` })
        .from(journalLines)
        .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
        .where(and(...scope, sql`${journalEntries.date} < ${range.from}`))
    : []
  const opening = Number(openingRows[0]?.opening ?? 0)

  const periodConditions = [...scope]
  if (range.from) periodConditions.push(sql`${journalEntries.date} >= ${range.from}`)
  if (range.to) periodConditions.push(sql`${journalEntries.date} <= ${range.to}`)
  const allLines = await db
    .select({
      entryId: journalLines.entryId,
      date: journalEntries.date,
      entryNumber: journalEntries.number,
      type: journalEntries.type,
      description: journalEntries.description,
      debit: journalLines.debit,
      credit: journalLines.credit,
      lineId: journalLines.id,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(...periodConditions))
    .orderBy(asc(journalEntries.date), asc(journalEntries.number), asc(journalLines.id))

  const lines: StatementLine[] = []
  let running = 0
  let totalDebit = 0
  let totalCredit = 0

  for (const l of allLines) {
    const net = l.debit - l.credit
    running += net
    totalDebit += l.debit
    totalCredit += l.credit
    lines.push({
      entryId: l.entryId,
      date: l.date,
      entryNumber: l.entryNumber,
      type: l.type,
      description: l.description,
      debit: l.debit,
      credit: l.credit,
      net,
      running: opening + running,
    })
  }

  return { party, opening, lines, closing: opening + running, totalDebit, totalCredit }
}

/** گردش دفتر کل یک طرف‌حساب در بازه (برای گزارش‌ها) */
export async function partyTurnover(orgId: string, from: string, to: string) {
  const rows = await db
    .select({
      partyId: journalLines.partyId,
      name: parties.name,
      kind: parties.kind,
      debit: sql<string>`sum(${journalLines.debit})`,
      credit: sql<string>`sum(${journalLines.credit})`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .innerJoin(parties, eq(parties.id, journalLines.partyId))
    .where(
      and(
        eq(journalLines.orgId, orgId),
        sql`${journalLines.partyId} is not null`,
        sql`${journalEntries.date} >= ${from}`,
        sql`${journalEntries.date} <= ${to}`,
      ),
    )
    .groupBy(journalLines.partyId, parties.name, parties.kind)
    .orderBy(desc(sql`sum(${journalLines.debit}) - sum(${journalLines.credit})`))
  return rows.map((r) => ({
    partyId: r.partyId ?? '',
    name: r.name,
    kind: r.kind,
    debit: Number(r.debit),
    credit: Number(r.credit),
    net: Number(r.debit) - Number(r.credit),
  }))
}

/* ────────────────────────── کالاها ────────────────────────── */

export async function createProduct(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  assertPermission(ctx, 'products.manage')
  const input = parseInput(productInputSchema, rawInput) as ProductInput
  return db.transaction(async (tx) => {
    const id = crypto.randomUUID()
    await tx.insert(products).values({
      id,
      orgId: ctx.orgId,
      name: input.name,
      unit: input.unit,
      defaultCommissionBps: input.defaultCommissionBps,
      defaultLaborPerKg: input.defaultLaborPerKg,
    })
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'product.create',
      entityType: 'product',
      entityId: id,
      summary: `ایجاد کالای «${input.name}»`,
    })
    return { id }
  })
}

export async function updateProduct(ctx: SessionContext, productId: string, rawInput: unknown): Promise<void> {
  assertPermission(ctx, 'products.manage')
  const input = parseInput(productInputSchema, rawInput) as ProductInput
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.orgId, ctx.orgId), eq(products.id, productId)))
      .limit(1)
    if (!rows[0]) throw new NotFoundError('کالا پیدا نشد.')
    await tx
      .update(products)
      .set({
        name: input.name,
        unit: input.unit,
        defaultCommissionBps: input.defaultCommissionBps,
        defaultLaborPerKg: input.defaultLaborPerKg,
        updatedAt: new Date(),
      })
      .where(eq(products.id, productId))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'product.update',
      entityType: 'product',
      entityId: productId,
      summary: `ویرایش کالای «${input.name}»`,
    })
  })
}

export async function listProducts(orgId: string, onlyActive = false): Promise<Product[]> {
  const conditions = [eq(products.orgId, orgId)]
  if (onlyActive) conditions.push(eq(products.isActive, true))
  return db
    .select()
    .from(products)
    .where(and(...conditions))
    .orderBy(asc(products.name))
}
