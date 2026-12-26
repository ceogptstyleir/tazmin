import 'server-only'
import { createHash } from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
import type { z } from 'zod'
import { db, type DbOrTx, type DbTx } from '@/lib/db'
import {
  accounts,
  chequeEvents,
  cheques,
  organizations,
  parties,
  products,
  purchaseExpenses,
  saleExpenses,
  type Party,
} from '@/lib/db/schema'
import { defaultOrgSettings, type OrgSettings, type PartyKind } from '@/lib/domain'
import { todayISO } from '@/lib/dates'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors'
import type { MoneyAccount, OrgChart } from '@/lib/accounting/ledger'
import type { ChequeInput } from '@/lib/validation/schemas'

export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? 'ورودی نامعتبر است')
  }
  return result.data
}

/** هش SHA-256 توکن خام (لینک اشتراک/دعوت) — فقط هش در دیتابیس ذخیره می‌شود */
export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

export async function getOrg(conn: DbOrTx, orgId: string) {
  const rows = await conn.select().from(organizations).where(eq(organizations.id, orgId)).limit(1)
  if (!rows[0]) throw new NotFoundError('مجموعه پیدا نشد.')
  return rows[0]
}

export async function getOrgSettings(conn: DbOrTx, orgId: string): Promise<OrgSettings> {
  const org = await getOrg(conn, orgId)
  return { ...defaultOrgSettings, ...(org.settings ?? {}) }
}

/** تنظیمات مجموعه بدون نیاز به اتصال — برای صفحات */
export function getOrgSettingsById(orgId: string): Promise<OrgSettings> {
  return getOrgSettings(db, orgId)
}

/** مشخصات مجموعه بدون نیاز به اتصال — برای صفحات */
export function getOrgById(orgId: string) {
  return getOrg(db, orgId)
}

/** حساب پولی (صندوق/بانک) را بررسی و برمی‌گرداند؛ متعلق به همین مجموعه باشد */
export async function requireMoneyAccount(
  conn: DbOrTx,
  orgId: string,
  accountId: string,
  subtype?: 'cash' | 'bank',
): Promise<MoneyAccount> {
  const rows = await conn
    .select({
      id: accounts.id,
      code: accounts.code,
      name: accounts.name,
      subtype: accounts.subtype,
      isMoney: accounts.isMoney,
      isActive: accounts.isActive,
    })
    .from(accounts)
    .where(and(eq(accounts.orgId, orgId), eq(accounts.id, accountId)))
    .limit(1)
  const row = rows[0]
  if (!row || !row.isMoney || !row.isActive) {
    throw new ValidationError('حساب صندوق/بانک انتخاب‌شده معتبر نیست.')
  }
  if (subtype && row.subtype !== subtype) {
    throw new ValidationError(subtype === 'bank' ? 'حساب بانکی انتخاب کنید.' : 'حساب صندوق انتخاب کنید.')
  }
  return { id: row.id, code: row.code, name: row.name, subtype: row.subtype as 'cash' | 'bank' }
}

/** حساب پیش‌فرض صندوق / اولین بانک مجموعه */
export function defaultCashAccount(chart: OrgChart): string {
  const cash = chart.money.find((m) => m.subtype === 'cash')
  if (!cash) throw new ValidationError('حساب صندوق تعریف نشده است.')
  return cash.id
}

export function defaultBankAccount(chart: OrgChart): string | null {
  return chart.money.find((m) => m.subtype === 'bank')?.id ?? null
}

/** طرف‌حساب را با بررسی نوع و تعلق به مجموعه برمی‌گرداند */
export async function requireParty(
  conn: DbOrTx,
  orgId: string,
  partyId: string,
  allowedKinds: readonly PartyKind[],
): Promise<Party> {
  const rows = await conn
    .select()
    .from(parties)
    .where(and(eq(parties.orgId, orgId), eq(parties.id, partyId)))
    .limit(1)
  const party = rows[0]
  if (!party || !party.isActive) throw new ValidationError('طرف‌حساب انتخاب‌شده معتبر نیست.')
  if (!allowedKinds.includes(party.kind)) {
    throw new ValidationError('نوع طرف‌حساب برای این عملیات مناسب نیست.')
  }
  return party
}

/** همهٔ کالاهای ارجاع‌شده در ردیف‌های سند باید متعلق به همین مجموعه باشند (جلوگیری از ارجاع بین‌مجموعه‌ای) */
export async function requireOwnedProducts(
  conn: DbOrTx,
  orgId: string,
  ids: readonly (string | null | undefined)[],
): Promise<void> {
  const unique = Array.from(new Set(ids.filter((v): v is string => Boolean(v))))
  if (unique.length === 0) return
  const rows = await conn
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.orgId, orgId), inArray(products.id, unique)))
  if (rows.length !== unique.length) throw new ValidationError('کالای انتخاب‌شده معتبر نیست.')
}

/** ثبت چک (دریافتی/پرداختی) در همان تراکنش سند */
export async function insertCheque(
  tx: DbTx,
  input: {
    orgId: string
    userId: string
    direction: 'received' | 'issued'
    partyId: string
    settlementId: string | null
    cheque: ChequeInput
    amount: number
    accountId: string | null
    description: string
  },
): Promise<string> {
  const id = crypto.randomUUID()
  await tx.insert(cheques).values({
    id,
    orgId: input.orgId,
    direction: input.direction,
    partyId: input.partyId,
    settlementId: input.settlementId,
    chequeNo: input.cheque.chequeNo,
    bankName: input.cheque.bankName,
    bankAccount: input.cheque.bankAccount || null,
    amount: input.amount,
    dueDate: input.cheque.dueDate,
    status: input.direction === 'received' ? 'in_hand' : 'issued',
    accountId: input.accountId,
    description: input.description || null,
    createdBy: input.userId,
  })
  return id
}

/**
 * ابطال چک‌های یک سند هنگام ابطال خود سند (مثلاً چک‌های خرج بار فروش/خرید یا چک‌های تسویه).
 * فقط چک‌هایی قابل ابطال‌اند که هنوز در وضعیت اولیه هستند؛ خطوط دفتر کل با سند معکوسِ خود سند برگشت می‌خورند.
 */
export async function cancelCheques(
  tx: DbTx,
  input: { orgId: string; userId: string; chequeIds: readonly string[]; journalEntryId: string | null; note: string },
): Promise<void> {
  const ids = Array.from(new Set(input.chequeIds))
  if (ids.length === 0) return
  const rows = await tx
    .select()
    .from(cheques)
    .where(and(eq(cheques.orgId, input.orgId), inArray(cheques.id, ids)))
    .for('update')
  for (const cheque of rows) {
    const initial = cheque.direction === 'received' ? 'in_hand' : 'issued'
    if (cheque.status !== initial) {
      throw new ConflictError(
        `چک ${cheque.chequeNo} در جریان وصول/پرداخت است؛ ابتدا آخرین وضعیت آن را برگردانید و سپس سند را ابطال کنید.`,
      )
    }
    await tx.update(cheques).set({ status: 'canceled', updatedAt: new Date() }).where(eq(cheques.id, cheque.id))
    await tx.insert(chequeEvents).values({
      orgId: input.orgId,
      chequeId: cheque.id,
      fromStatus: initial,
      toStatus: 'canceled',
      date: todayISO(),
      note: input.note,
      journalEntryId: input.journalEntryId,
      createdBy: input.userId,
    })
  }
}

/** شناسهٔ چک‌های صادرهٔ مخارج یک سند فروش/خرید */
export async function expenseChequeIds(
  tx: DbTx,
  table: 'sale' | 'purchase',
  documentId: string,
  orgId: string,
): Promise<string[]> {
  const rows =
    table === 'sale'
      ? await tx
          .select({ chequeId: saleExpenses.chequeId })
          .from(saleExpenses)
          .where(and(eq(saleExpenses.orgId, orgId), eq(saleExpenses.saleId, documentId)))
      : await tx
          .select({ chequeId: purchaseExpenses.chequeId })
          .from(purchaseExpenses)
          .where(and(eq(purchaseExpenses.orgId, orgId), eq(purchaseExpenses.purchaseId, documentId)))
  return rows.map((r) => r.chequeId).filter((v): v is string => Boolean(v))
}
