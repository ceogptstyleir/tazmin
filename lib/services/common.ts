import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { z } from 'zod'
import type { DbOrTx, DbTx } from '@/lib/db'
import { accounts, cheques, organizations, parties, type Party } from '@/lib/db/schema'
import { defaultOrgSettings, type OrgSettings, type PartyKind } from '@/lib/domain'
import { NotFoundError, ValidationError } from '@/lib/errors'
import type { MoneyAccount, OrgChart } from '@/lib/accounting/ledger'
import type { ChequeInput } from '@/lib/validation/schemas'

export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? 'ورودی نامعتبر است')
  }
  return result.data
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
