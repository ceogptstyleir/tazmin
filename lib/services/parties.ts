import 'server-only'
import { and, asc, desc, eq, like, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { journalEntries, journalLines, parties, products, type Party, type Product } from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import { NotFoundError } from '@/lib/errors'
import { partyAccountKey } from '@/lib/accounting/chart'
import { openingBalancePosting } from '@/lib/accounting/postings'
import { postJournalEntry } from '@/lib/accounting/ledger'
import { todayISO } from '@/lib/dates'
import { parseInput } from '@/lib/services/common'
import type { PartyKind } from '@/lib/domain'
import { partyInputSchema, productInputSchema } from '@/lib/validation/schemas'
import type { PartyInput, ProductInput } from '@/lib/validation/schemas'

/* ────────────────────────── طرف‌حساب‌ها ────────────────────────── */

export async function createParty(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  const input = parseInput(partyInputSchema, rawInput) as PartyInput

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

/** ویرایش اطلاعات هویتی؛ ماندهٔ اولیه پس از ثبت تغییرناپذیر است (سند مالی) */
export async function updateParty(ctx: SessionContext, partyId: string, rawInput: unknown): Promise<void> {
  const input = parseInput(partyInputSchema, rawInput) as PartyInput
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(parties)
      .where(and(eq(parties.orgId, ctx.orgId), eq(parties.id, partyId)))
      .limit(1)
    const party = rows[0]
    if (!party) throw new NotFoundError('طرف‌حساب پیدا نشد.')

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
  const conditions = [eq(parties.orgId, orgId)]
  if (filters.kind) conditions.push(eq(parties.kind, filters.kind))
  if (filters.onlyActive) conditions.push(eq(parties.isActive, true))
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_]/g, '')}%`
    const search = or(like(parties.name, term), like(parties.phone, term))
    if (search) conditions.push(search)
  }

  const rows = await db
    .select({
      party: parties,
      net: sql<string>`(select coalesce(sum(jl.debit - jl.credit), 0) from journal_lines jl where jl.orgId = ${parties.orgId} and jl.partyId = ${parties.id})`,
    })
    .from(parties)
    .where(and(...conditions))
    .orderBy(asc(parties.name))
    .limit(500)

  return rows.map((r) => ({ ...r.party, net: Number(r.net) }))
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
 */
export async function getPartyStatement(
  orgId: string,
  partyId: string,
  range: { from?: string; to?: string } = {},
): Promise<PartyStatement | null> {
  const party = await getParty(orgId, partyId)
  if (!party) return null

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
    .where(and(eq(journalLines.orgId, orgId), eq(journalLines.partyId, partyId)))
    .orderBy(asc(journalEntries.date), asc(journalEntries.number), asc(journalLines.id))

  let opening = 0
  const lines: StatementLine[] = []
  let running = 0
  let totalDebit = 0
  let totalCredit = 0

  for (const l of allLines) {
    if (range.from && l.date < range.from) {
      opening += l.debit - l.credit
      continue
    }
    if (range.to && l.date > range.to) continue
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
  return db.select().from(products).where(and(...conditions)).orderBy(asc(products.name))
}
