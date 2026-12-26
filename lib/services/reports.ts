import 'server-only'
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts, cheques, journalEntries, journalLines, parties, sales, type Account } from '@/lib/db/schema'
import type { AccountType } from '@/lib/domain'
import {
  addDaysISO,
  currentJalaliMonthRange,
  jalaliMonthLabel,
  lastJalaliMonthsRange,
  startOfJalaliMonth,
  todayISO,
} from '@/lib/dates'
import { naturalBalance } from '@/lib/accounting/ledger'

/* ────────────────────────── ماندهٔ حساب‌ها ────────────────────────── */

export type AccountBalance = {
  account: Account
  debit: number
  credit: number
  balance: number
}

/** ماندهٔ طبیعی همهٔ حساب‌ها تا تاریخ مشخص (یا کل دوره) */
export async function getAccountBalances(orgId: string, to?: string): Promise<AccountBalance[]> {
  const accRows = await db.select().from(accounts).where(eq(accounts.orgId, orgId)).orderBy(accounts.code)

  const conditions = [eq(journalLines.orgId, orgId)]
  if (to) conditions.push(sql`${journalEntries.date} <= ${to}`)

  const sums = await db
    .select({
      accountId: journalLines.accountId,
      debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
      credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(...conditions))
    .groupBy(journalLines.accountId)

  const map = new Map(sums.map((s) => [s.accountId, { debit: Number(s.debit), credit: Number(s.credit) }]))

  return accRows.map((account) => {
    const t = map.get(account.id) ?? { debit: 0, credit: 0 }
    return { account, debit: t.debit, credit: t.credit, balance: naturalBalance(account.type, t) }
  })
}

function sumBySubtypes(rows: AccountBalance[], subtypes: readonly string[]): number {
  return rows.filter((r) => subtypes.includes(r.account.subtype)).reduce((s, r) => s + r.balance, 0)
}

/* ────────────────────────── داشبورد ────────────────────────── */

export type DashboardData = {
  today: string
  todaySalesTotal: number
  todaySalesCount: number
  monthSalesTotal: number
  receivableTotal: number
  payableTotal: number
  partnerTotal: number
  cashTotal: number
  bankTotal: number
  chequesInHandTotal: number
  chequesDueSoon: { count: number; total: number }
  monthly: { month: string; total: number }[]
  recentSales: {
    id: string
    number: number
    kind: string
    date: string
    customerName: string
    netTotal: number
    status: string
  }[]
}

/** داشبورد: بازه‌ها بر اساس ماه و سال شمسی‌اند و همه‌جا «امروز» به وقت تهران است */
export async function getDashboard(orgId: string): Promise<DashboardData> {
  const today = todayISO()
  const month = currentJalaliMonthRange()
  const balances = await getAccountBalances(orgId)

  const [salesAgg] = await db
    .select({
      todayTotal: sql<string>`coalesce(sum(case when ${sales.date} = ${today} and ${sales.status} = 'posted' then ${sales.netTotal} else 0 end), 0)`,
      todayCount: sql<string>`coalesce(sum(case when ${sales.date} = ${today} and ${sales.status} = 'posted' then 1 else 0 end), 0)`,
      monthTotal: sql<string>`coalesce(sum(case when ${sales.date} >= ${month.from} and ${sales.date} <= ${today} and ${sales.status} = 'posted' then ${sales.netTotal} else 0 end), 0)`,
    })
    .from(sales)
    .where(eq(sales.orgId, orgId))

  const dueSoonTo = addDaysISO(today, 7)
  const [dueAgg] = await db
    .select({
      count: sql<string>`count(*)`,
      total: sql<string>`coalesce(sum(${cheques.amount}), 0)`,
    })
    .from(cheques)
    .where(
      and(
        eq(cheques.orgId, orgId),
        eq(cheques.direction, 'received'),
        sql`${cheques.status} in ('in_hand', 'deposited')`,
        lte(cheques.dueDate, dueSoonTo),
      ),
    )

  // نمودار ماهانه: جمع فروش روزانهٔ ۶ ماه شمسی اخیر، گروه‌بندی‌شده بر اساس ماه شمسی
  const chartRange = lastJalaliMonthsRange(6)
  const dailyRows = await db
    .select({ date: sales.date, total: sql<string>`coalesce(sum(${sales.netTotal}), 0)` })
    .from(sales)
    .where(
      and(eq(sales.orgId, orgId), eq(sales.status, 'posted'), gte(sales.date, chartRange.from), lte(sales.date, today)),
    )
    .groupBy(sales.date)
  const byMonth = new Map<string, number>()
  for (const row of dailyRows) {
    const label = jalaliMonthLabel(row.date)
    byMonth.set(label, (byMonth.get(label) ?? 0) + Number(row.total))
  }
  const monthLabels: string[] = []
  let cursor = startOfJalaliMonth(today)
  monthLabels.push(jalaliMonthLabel(cursor))
  for (let i = 1; i < 6; i++) {
    cursor = startOfJalaliMonth(addDaysISO(cursor, -1))
    monthLabels.unshift(jalaliMonthLabel(cursor))
  }

  const recent = await db
    .select({
      id: sales.id,
      number: sales.number,
      kind: sales.kind,
      date: sales.date,
      customerName: parties.name,
      netTotal: sales.netTotal,
      status: sales.status,
    })
    .from(sales)
    .innerJoin(parties, eq(parties.id, sales.customerId))
    .where(eq(sales.orgId, orgId))
    .orderBy(desc(sales.date), desc(sales.number))
    .limit(6)

  return {
    today,
    todaySalesTotal: Number(salesAgg?.todayTotal ?? 0),
    todaySalesCount: Number(salesAgg?.todayCount ?? 0),
    monthSalesTotal: Number(salesAgg?.monthTotal ?? 0),
    receivableTotal: sumBySubtypes(balances, ['receivable']),
    payableTotal: sumBySubtypes(balances, ['payable']),
    partnerTotal: sumBySubtypes(balances, ['partner']),
    cashTotal: sumBySubtypes(balances, ['cash']),
    bankTotal: sumBySubtypes(balances, ['bank']),
    chequesInHandTotal: sumBySubtypes(balances, ['cheques_in_hand', 'cheques_in_collection']),
    chequesDueSoon: { count: Number(dueAgg?.count ?? 0), total: Number(dueAgg?.total ?? 0) },
    monthly: monthLabels.map((label) => ({ month: label, total: byMonth.get(label) ?? 0 })),
    recentSales: recent,
  }
}

/* ────────────────────────── صورت سود و زیان ────────────────────────── */

export type IncomeStatement = {
  from: string
  to: string
  income: { code: string; name: string; amount: number }[]
  expenses: { code: string; name: string; amount: number }[]
  totalIncome: number
  totalExpenses: number
  netProfit: number
}

export async function getIncomeStatement(orgId: string, from: string, to: string): Promise<IncomeStatement> {
  const balances = await getAccountBalances(orgId, to)
  // گردش دوره = مانده تا پایان دوره منهای مانده تا ابتدای دوره
  const before = await getAccountBalances(orgId, prevDay(from))
  const beforeMap = new Map(before.map((b) => [b.account.id, b.balance]))

  const period = balances
    .map((b) => ({ ...b, period: b.balance - (beforeMap.get(b.account.id) ?? 0) }))
    .filter((b) => (b.account.type === 'income' || b.account.type === 'expense') && b.period !== 0)

  const income = period
    .filter((p) => p.account.type === 'income')
    .map((p) => ({ code: p.account.code, name: p.account.name, amount: p.period }))
  const expenses = period
    .filter((p) => p.account.type === 'expense')
    .map((p) => ({ code: p.account.code, name: p.account.name, amount: p.period }))

  const totalIncome = income.reduce((s, i) => s + i.amount, 0)
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0)

  return { from, to, income, expenses, totalIncome, totalExpenses, netProfit: totalIncome - totalExpenses }
}

function prevDay(iso: string): string {
  return new Date(Date.parse(iso + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
}

/* ────────────────────────── ترازنامه ────────────────────────── */

export type BalanceSheet = {
  to: string
  assets: { code: string; name: string; amount: number }[]
  liabilities: { code: string; name: string; amount: number }[]
  equity: { code: string; name: string; amount: number }[]
  profit: number
  totalAssets: number
  totalLiabilitiesAndEquity: number
}

export async function getBalanceSheet(orgId: string, to: string): Promise<BalanceSheet> {
  const balances = await getAccountBalances(orgId, to)
  const pick = (type: AccountType) =>
    balances
      .filter((b) => b.account.type === type && b.balance !== 0)
      .map((b) => ({ code: b.account.code, name: b.account.name, amount: b.balance }))

  const assets = pick('asset')
  const liabilities = pick('liability')
  const equity = pick('equity')
  const income = pick('income')
  const expenses = pick('expense')
  const profit = income.reduce((s, i) => s + i.amount, 0) - expenses.reduce((s, e) => s + e.amount, 0)

  const totalAssets = assets.reduce((s, a) => s + a.amount, 0)
  const totalLiabilitiesAndEquity =
    liabilities.reduce((s, a) => s + a.amount, 0) + equity.reduce((s, a) => s + a.amount, 0) + profit

  return { to, assets, liabilities, equity, profit, totalAssets, totalLiabilitiesAndEquity }
}

/* ────────────────────────── تراز آزمایشی ────────────────────────── */

export async function getTrialBalance(orgId: string, to?: string) {
  const rows = (await getAccountBalances(orgId, to)).filter((r) => r.debit !== 0 || r.credit !== 0)
  const totalDebit = rows.reduce((s, r) => s + r.debit, 0)
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0)
  return { rows, totalDebit, totalCredit, balanced: totalDebit === totalCredit }
}

/* ────────────────────────── گزارش روزانه ────────────────────────── */

export type DailyReport = {
  date: string
  salesByKind: { kind: string; count: number; total: number }[]
  salesTotal: number
  receiptsTotal: number
  paymentsTotal: number
  expenses: { freight: number; general: number; salary: number; labor: number }
  cashIn: number
  cashOut: number
  netCash: number
}

export async function getDailyReport(orgId: string, date: string): Promise<DailyReport> {
  const salesRows = await db
    .select({
      kind: sales.kind,
      count: sql<string>`count(*)`,
      total: sql<string>`coalesce(sum(${sales.netTotal}), 0)`,
    })
    .from(sales)
    .where(and(eq(sales.orgId, orgId), eq(sales.date, date), eq(sales.status, 'posted')))
    .groupBy(sales.kind)

  const lines = await db
    .select({
      type: journalEntries.type,
      debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
      credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(eq(journalLines.orgId, orgId), eq(journalEntries.date, date)))
    .groupBy(journalEntries.type)

  const byType = new Map(lines.map((l) => [l.type, { debit: Number(l.debit), credit: Number(l.credit) }]))

  const moneyLines = await db
    .select({
      debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
      credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
    .where(and(eq(journalLines.orgId, orgId), eq(journalEntries.date, date), eq(accounts.isMoney, true)))

  const expenseLines = await db
    .select({
      subtype: accounts.subtype,
      debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
      credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
    .where(and(eq(journalLines.orgId, orgId), eq(journalEntries.date, date)))
    .groupBy(accounts.subtype)

  const exp = new Map(expenseLines.map((e) => [e.subtype, Number(e.debit) - Number(e.credit)]))
  const cashIn = Number(moneyLines[0]?.debit ?? 0)
  const cashOut = Number(moneyLines[0]?.credit ?? 0)

  const salesByKind = salesRows.map((s) => ({ kind: s.kind, count: Number(s.count), total: Number(s.total) }))

  return {
    date,
    salesByKind,
    salesTotal: salesByKind.reduce((s, k) => s + k.total, 0),
    receiptsTotal: byType.get('receipt')?.debit ?? 0,
    paymentsTotal: byType.get('payment')?.credit ?? 0,
    expenses: {
      freight: exp.get('expense_freight') ?? 0,
      general: exp.get('expense_general') ?? 0,
      salary: exp.get('expense_salary') ?? 0,
      labor: exp.get('expense_labor') ?? 0,
    },
    cashIn,
    cashOut,
    netCash: cashIn - cashOut,
  }
}

/* ────────────────────────── گردش صندوق و بانک ────────────────────────── */

export type CashFlowRow = {
  accountId: string
  code: string
  name: string
  subtype: string
  opening: number
  inflow: number
  outflow: number
  closing: number
}

export async function getCashReport(orgId: string, from: string, to: string): Promise<CashFlowRow[]> {
  const balances = await getAccountBalances(orgId, prevDay(from))
  const openingMap = new Map(balances.map((b) => [b.account.id, b.balance]))
  const moneyAccounts = balances.filter((b) => b.account.isMoney)

  const rows = await db
    .select({
      accountId: journalLines.accountId,
      debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
      credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(eq(journalLines.orgId, orgId), gte(journalEntries.date, from), lte(journalEntries.date, to)))
    .groupBy(journalLines.accountId)
  const flow = new Map(rows.map((r) => [r.accountId, { debit: Number(r.debit), credit: Number(r.credit) }]))

  return moneyAccounts.map((m) => {
    const f = flow.get(m.account.id) ?? { debit: 0, credit: 0 }
    const opening = openingMap.get(m.account.id) ?? 0
    return {
      accountId: m.account.id,
      code: m.account.code,
      name: m.account.name,
      subtype: m.account.subtype,
      opening,
      inflow: f.debit,
      outflow: f.credit,
      closing: opening + f.debit - f.credit,
    }
  })
}

/* ────────────────────────── بدهکاران / بستانکاران ────────────────────────── */

export type PartyBalanceRow = { id: string; name: string; phone: string | null; balance: number }

/** ماندهٔ طرف‌حساب‌ها به تفکیک نوع. balance همیشه «طلب ما» مثبت است */
export async function getPartyBalances(
  orgId: string,
  kind: 'customer' | 'supplier' | 'partner' | 'employee' | 'other',
): Promise<PartyBalanceRow[]> {
  const rows = await db
    .select({
      id: parties.id,
      name: parties.name,
      phone: parties.phone,
      net: sql<string>`coalesce(sum(${journalLines.debit}) - sum(${journalLines.credit}), 0)`,
    })
    .from(parties)
    .leftJoin(journalLines, and(eq(journalLines.partyId, parties.id), eq(journalLines.orgId, orgId)))
    .where(and(eq(parties.orgId, orgId), eq(parties.kind, kind)))
    .groupBy(parties.id, parties.name, parties.phone)
    .orderBy(desc(sql`coalesce(sum(${journalLines.debit}) - sum(${journalLines.credit}), 0)`))

  return rows
    .map((r) => ({ id: r.id, name: r.name, phone: r.phone, balance: Number(r.net) }))
    .filter((r) => r.balance !== 0)
}

/* ────────────────────────── خلاصهٔ چک‌ها ────────────────────────── */

export async function getChequeSummary(orgId: string) {
  const rows = await db
    .select({
      direction: cheques.direction,
      status: cheques.status,
      count: sql<string>`count(*)`,
      total: sql<string>`coalesce(sum(${cheques.amount}), 0)`,
    })
    .from(cheques)
    .where(eq(cheques.orgId, orgId))
    .groupBy(cheques.direction, cheques.status)
  return rows.map((r) => ({
    direction: r.direction,
    status: r.status,
    count: Number(r.count),
    total: Number(r.total),
  }))
}
