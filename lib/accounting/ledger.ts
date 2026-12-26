import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { db, type DbOrTx, type DbTx } from '@/lib/db'
import { accounts, docCounters, journalEntries, journalLines, organizations } from '@/lib/db/schema'
import type { AccountType, JournalType, OrgSettings } from '@/lib/domain'
import { SYSTEM_ACCOUNTS, type SystemAccountKey } from '@/lib/accounting/chart'
import { assertBalanced, reverseLines, type PostingLine, type ResolvedLine } from '@/lib/accounting/postings'
import { todayISO } from '@/lib/dates'
import { PeriodLockedError } from '@/lib/errors'

/* ────────────────────────── شماره‌گذاری اتمیک ────────────────────────── */

/**
 * شمارهٔ بعدی سند را به صورت اتمیک برمی‌دارد. روی ردیف قفل می‌ماند تا پایان تراکنش،
 * پس دو درخواست هم‌زمان هرگز شمارهٔ یکسان نمی‌گیرند.
 *
 * شماره‌گذاری برای هر مجموعه و هر نوع سند یک دنبالهٔ پیوسته و بدون ریست سالانه است
 * (سال ثابت ۰) تا قید یکتایی (orgId, number) در همهٔ سال‌ها برقرار بماند.
 */
export async function nextDocumentNumber(tx: DbTx, orgId: string, kind: string): Promise<number> {
  const year = 0
  await tx
    .insert(docCounters)
    .values({ orgId, kind, year, nextNumber: 1 })
    .onDuplicateKeyUpdate({ set: { nextNumber: sql`${docCounters.nextNumber} + 1` } })

  const [row] = await tx
    .select({ n: docCounters.nextNumber })
    .from(docCounters)
    .where(and(eq(docCounters.orgId, orgId), eq(docCounters.kind, kind), eq(docCounters.year, year)))
    .for('update')

  if (!row) throw new Error('Document counter row missing')
  return row.n
}

/* ────────────────────────── حساب‌های مجموعه ────────────────────────── */

export type MoneyAccount = { id: string; code: string; name: string; subtype: 'cash' | 'bank' }
export type OrgChart = {
  /** کلید حساب سیستمی → شناسه */
  byKey: Record<SystemAccountKey, string>
  money: MoneyAccount[]
  /** شناسهٔ همهٔ حساب‌های مجموعه (برای اعتبارسنجی accountId ورودی) */
  allIds: Set<string>
}

export async function loadChart(conn: DbOrTx, orgId: string): Promise<OrgChart> {
  const rows = await conn
    .select({
      id: accounts.id,
      code: accounts.code,
      name: accounts.name,
      subtype: accounts.subtype,
      isMoney: accounts.isMoney,
      isSystem: accounts.isSystem,
      isActive: accounts.isActive,
    })
    .from(accounts)
    .where(eq(accounts.orgId, orgId))

  const byKey = {} as Record<SystemAccountKey, string>
  const money: MoneyAccount[] = []
  const allIds = new Set<string>()

  for (const row of rows) {
    allIds.add(row.id)
    if (row.isSystem && row.subtype in SYSTEM_BY_KEY) {
      byKey[row.subtype as SystemAccountKey] = row.id
    }
    if (row.isMoney && row.isActive && (row.subtype === 'cash' || row.subtype === 'bank')) {
      money.push({ id: row.id, code: row.code, name: row.name, subtype: row.subtype })
    }
  }

  for (const def of SYSTEM_ACCOUNTS) {
    if (!byKey[def.key]) throw new Error(`Chart of accounts is incomplete: missing ${def.key}`)
  }

  return { byKey, money, allIds }
}

const SYSTEM_BY_KEY: Record<string, true> = Object.fromEntries(SYSTEM_ACCOUNTS.map((a) => [a.key, true])) as Record<
  string,
  true
>

/** ساخت دفتر حساب‌های پیش‌فرض برای یک مجموعهٔ جدید */
export async function seedChartOfAccounts(tx: DbTx, orgId: string): Promise<void> {
  const rows = SYSTEM_ACCOUNTS.map((a) => ({
    id: crypto.randomUUID(),
    orgId,
    code: a.code,
    name: a.name,
    type: a.type,
    subtype: a.key,
    isMoney: a.isMoney,
    isSystem: true,
    isActive: true,
  }))
  await tx.insert(accounts).values(rows)
}

/* ────────────────────────── ثبت سند ────────────────────────── */

export type PostEntryParams = {
  orgId: string
  userId: string | null
  type: JournalType
  date: string
  description: string
  refType?: string | null
  refId?: string | null
  reversesId?: string | null
  lines: PostingLine[]
}

/**
 * سند را با شمارهٔ اتمیک و خطوط متوازن ثبت می‌کند. تمام بررسی‌ها اینجا متمرکز است
 * تا هیچ مسیری نتواند سند ناتراز یا با حساب بیگانه وارد دفتر کند.
 */
export async function postJournalEntry(tx: DbTx, params: PostEntryParams): Promise<string> {
  if (params.lines.length === 0) throw new Error('Journal entry has no lines')
  if (params.description.trim().length === 0) throw new Error('Journal entry needs a description')

  // قفل دورهٔ مالی: هر سندی که تاریخش در دورهٔ بسته باشد ثبت نمی‌شود
  await assertPeriodOpen(tx, params.orgId, params.date)

  const chart = await loadChart(tx, params.orgId)
  const resolved: ResolvedLine[] = params.lines.map((line) => {
    let accountId: string
    if (line.accountId) {
      if (!chart.allIds.has(line.accountId)) throw new Error('Account does not belong to organization')
      accountId = line.accountId
    } else if (line.accountKey) {
      accountId = chart.byKey[line.accountKey]
    } else {
      throw new Error('Posting line needs accountKey or accountId')
    }
    return {
      accountId,
      partyId: line.partyId ?? null,
      debit: line.debit ?? 0,
      credit: line.credit ?? 0,
      memo: line.memo ?? null,
    }
  })

  assertBalanced(resolved)

  const number = await nextDocumentNumber(tx, params.orgId, 'journal')
  const entryId = crypto.randomUUID()

  await tx.insert(journalEntries).values({
    id: entryId,
    orgId: params.orgId,
    number,
    date: params.date,
    type: params.type,
    refType: params.refType ?? null,
    refId: params.refId ?? null,
    description: params.description.slice(0, 500),
    reversesId: params.reversesId ?? null,
    createdBy: params.userId,
  })

  await tx.insert(journalLines).values(
    resolved.map((l) => ({
      orgId: params.orgId,
      entryId,
      accountId: l.accountId,
      partyId: l.partyId,
      debit: l.debit,
      credit: l.credit,
      memo: l.memo ? l.memo.slice(0, 255) : null,
    })),
  )

  return entryId
}

/** ابطال سند: یک سند معکوس با همان مبالغ ثبت می‌کند (سند اصلی دست‌نخورده می‌ماند) */
export async function reverseJournalEntry(
  tx: DbTx,
  params: { orgId: string; userId: string | null; entryId: string; date: string; description: string },
): Promise<string> {
  const original = await tx
    .select()
    .from(journalEntries)
    .where(and(eq(journalEntries.orgId, params.orgId), eq(journalEntries.id, params.entryId)))
    .limit(1)
  if (!original[0]) throw new Error('Journal entry not found')
  if (original[0].type === 'reversal') throw new Error('Cannot reverse a reversal entry')

  const chart = await loadChart(tx, params.orgId)
  const keyByAccountId = new Map<string, SystemAccountKey>()
  for (const [k, v] of Object.entries(chart.byKey)) keyByAccountId.set(v, k as SystemAccountKey)

  const lines = await tx.select().from(journalLines).where(eq(journalLines.entryId, params.entryId))

  // خطوط اصلی بدون جابه‌جایی بدهکار/بستانکار بازسازی می‌شوند؛
  // reverseLines در ادامه طرف‌ها را معکوس می‌کند.
  const postingLines: PostingLine[] = lines.map((l) => {
    const systemKey = keyByAccountId.get(l.accountId)
    return {
      ...(systemKey ? { accountKey: systemKey } : { accountId: l.accountId }),
      partyId: l.partyId,
      debit: l.debit,
      credit: l.credit,
      memo: l.memo ?? undefined,
    }
  })

  return postJournalEntry(tx, {
    orgId: params.orgId,
    userId: params.userId,
    type: 'reversal',
    date: params.date,
    description: params.description,
    refType: original[0].refType,
    refId: original[0].refId,
    reversesId: params.entryId,
    lines: reverseLines(postingLines),
  })
}

/* ────────────────────────── قفل دورهٔ مالی ────────────────────────── */

/** تاریخ قفل دورهٔ مجموعه (ISO) یا null اگر قفلی فعال نباشد */
export async function periodLockOf(conn: DbOrTx, orgId: string): Promise<string | null> {
  const rows = await conn
    .select({ settings: organizations.settings })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1)
  return (rows[0]?.settings as OrgSettings | null)?.closedBefore ?? null
}

/** سند با تاریخ ≤ تاریخ قفل قابل ثبت نیست (هم برای ثبت جدید و هم برای ابطال سند اصلی) */
export async function assertPeriodOpen(conn: DbOrTx, orgId: string, date: string): Promise<void> {
  const closedBefore = await periodLockOf(conn, orgId)
  if (closedBefore && date <= closedBefore) throw new PeriodLockedError(closedBefore)
}

/** سند معکوس برای ابطال: تاریخ امروز (به وقت تهران) و بررسی قفل روی تاریخ سند اصلی */
export async function reverseDocument(
  tx: DbTx,
  params: { orgId: string; userId: string; entryId: string; originalDate: string; description: string },
): Promise<string> {
  await assertPeriodOpen(tx, params.orgId, params.originalDate)
  return reverseJournalEntry(tx, {
    orgId: params.orgId,
    userId: params.userId,
    entryId: params.entryId,
    date: todayISO(),
    description: params.description,
  })
}

/* ────────────────────────── مانده‌ها ────────────────────────── */

export type AccountTotals = { debit: number; credit: number }

/** جمع بدهکار و بستانکار حساب (اختیاری: تا تاریخ مشخص) */
export async function accountTotals(
  conn: DbOrTx,
  orgId: string,
  accountId: string,
  opts: { to?: string } = {},
): Promise<AccountTotals> {
  const conditions = [eq(journalLines.orgId, orgId), eq(journalLines.accountId, accountId)]
  const rows = await conn
    .select({
      debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
      credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(opts.to ? and(...conditions, sql`${journalEntries.date} <= ${opts.to}`) : and(...conditions))
  const row = rows[0]
  return { debit: Number(row?.debit ?? 0), credit: Number(row?.credit ?? 0) }
}

/** مانده با علامت طبیعی حساب: دارایی/هزینه بدهکار مثبت، بدهی/درآمد/سرمایه بستانکار مثبت */
export function naturalBalance(type: AccountType, totals: AccountTotals): number {
  switch (type) {
    case 'asset':
    case 'expense':
      return totals.debit - totals.credit
    case 'liability':
    case 'equity':
    case 'income':
      return totals.credit - totals.debit
  }
}

/** ماندهٔ خالص طرف‌حساب از روی خطوط دفتر: مثبت = طرف‌حساب به ما بدهکار است */
export async function partyNetBalance(
  conn: DbOrTx,
  orgId: string,
  partyId: string,
  opts: { to?: string } = {},
): Promise<number> {
  const rows = await conn
    .select({
      net: sql<string>`coalesce(sum(${journalLines.debit}) - sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(
      opts.to
        ? and(
            eq(journalLines.orgId, orgId),
            eq(journalLines.partyId, partyId),
            sql`${journalEntries.date} <= ${opts.to}`,
          )
        : and(eq(journalLines.orgId, orgId), eq(journalLines.partyId, partyId)),
    )
  return Number(rows[0]?.net ?? 0)
}

/** جمع کل بدهکار و بستانکار دفتر — برای بررسی سلامت (تراز آزمایشی) */
export async function trialBalanceTotals(conn: DbOrTx, orgId: string): Promise<AccountTotals> {
  const rows = await conn
    .select({
      debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
      credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .where(eq(journalLines.orgId, orgId))
  return { debit: Number(rows[0]?.debit ?? 0), credit: Number(rows[0]?.credit ?? 0) }
}

export { db }
