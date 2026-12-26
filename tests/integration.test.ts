/**
 * تست یکپارچهٔ چرخهٔ کامل حسابداری + کنترل‌های دسترسی، دعوت‌ها و قفل دوره روی دیتابیس واقعی.
 * اجرا: RUN_DB_TESTS=1 DATABASE_URL=mysql://user:pass@127.0.0.1:3306/tazmin_test npx vitest run tests/integration.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import {
  cashEntries as cashEntriesTable,
  cheques as chequesTable,
  invitations as invitationsTable,
  loans as loansTable,
  loanInstallments as installmentsTable,
  memberships as membershipsTable,
  products as productsTable,
  sales as salesTable,
  settlements as settlementsTable,
  storageLots as lotsTable,
  transfers as transfersTable,
  user,
} from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { ForbiddenError } from '@/lib/errors'
import { permissionsForRole, rolePermissions, type Permission, type Role } from '@/lib/domain'
import { addDaysISO, addMonthsISO, todayISO } from '@/lib/dates'
import {
  acceptInvitation,
  inviteMember,
  listInvitations,
  peekInvitation,
  provisionOrganization,
  revokeInvitation,
  setPeriodLock,
  transferOwnership,
  updateMember,
} from '@/lib/services/org'
import {
  createParty,
  createProduct,
  getPartyStatement,
  listParties,
  listPartiesPage,
  updateParty,
} from '@/lib/services/parties'
import {
  createSale,
  getSaleDetail,
  getSharedSale,
  listSales,
  regenerateShareToken,
  revokeShareToken,
  voidSale,
} from '@/lib/services/sales'
import { createPurchase, voidPurchase } from '@/lib/services/purchases'
import {
  changeChequeStatus,
  createCashEntry,
  createLoan,
  createSettlement,
  createTransfer,
  payLoanInstallment,
  undoChequeEvent,
  undoInstallmentPayment,
  voidCashEntry,
  voidLoan,
  voidSettlement,
  voidTransfer,
} from '@/lib/services/finance'
import { getLotDetail } from '@/lib/services/storage'
import {
  getBalanceSheet,
  getDashboard,
  getIncomeStatement,
  getPartyBalances,
  getTrialBalance,
} from '@/lib/services/reports'
import { accountTotals, loadChart, partyNetBalance } from '@/lib/accounting/ledger'

const run = process.env.RUN_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)

afterAll(async () => {
  if (run) await pool.end()
})

/* ────────────────────────── ابزار مشترک ────────────────────────── */

async function createUser(label: string, email?: string): Promise<{ id: string; name: string; email: string }> {
  const id = randomUUID()
  const address = email ?? `${id}@test.local`
  await db.insert(user).values({ id, name: `${label} user`, email: address })
  return { id, name: `${label} user`, email: address }
}

/** مالک یک مجموعهٔ تازه؛ عضویت واقعی از دیتابیس خوانده می‌شود */
async function createContext(label: string): Promise<SessionContext> {
  const account = await createUser(label)
  const orgName = `مجموعه ${label}`
  const { orgId } = await db.transaction(async (tx) => provisionOrganization(tx, { userId: account.id, orgName }))
  const membership = (await db.select().from(membershipsTable).where(eq(membershipsTable.orgId, orgId)).limit(1))[0]!
  return {
    userId: account.id,
    userName: account.name,
    userEmail: account.email,
    orgId,
    orgName,
    role: 'owner' as Role,
    permissions: rolePermissions.owner as readonly Permission[],
    membershipId: membership.id,
    orgs: [{ orgId, orgName, role: 'owner' as Role, membershipId: membership.id }],
  }
}

/** افزودن یک کاربر تازه با نقش دلخواه به یک مجموعهٔ موجود */
async function addMember(org: SessionContext, label: string, role: Role): Promise<SessionContext> {
  const account = await createUser(label)
  const membershipId = randomUUID()
  await db
    .insert(membershipsTable)
    .values({ id: membershipId, orgId: org.orgId, userId: account.id, role, isActive: true })
  return {
    userId: account.id,
    userName: account.name,
    userEmail: account.email,
    orgId: org.orgId,
    orgName: org.orgName,
    role,
    permissions: Array.from(permissionsForRole(role)),
    membershipId,
    orgs: [{ orgId: org.orgId, orgName: org.orgName, role, membershipId }],
  }
}

const ITEM = {
  description: 'بار آزمایشی',
  count: 0,
  grossWeightG: 0,
  tareWeightG: 0,
  netWeightG: 100_000,
  unitPrice: 50_000,
}

function tradeSale(customerId: string, date: string, extra: Record<string, unknown> = {}) {
  return {
    kind: 'trade' as const,
    customerId,
    date,
    saleType: 'credit' as const,
    mode: 'net_weight' as const,
    items: [{ ...ITEM, commissionBps: 0, laborAmount: 0 }],
    partners: [],
    notes: '',
    ...extra,
  }
}

/* ────────────────────────── چرخهٔ حسابداری ────────────────────────── */

describe.skipIf(!run)('accounting cycle (real database)', () => {
  let ctx: SessionContext
  let otherCtx: SessionContext
  let customerId = ''
  let supplierId = ''
  let partnerId = ''
  let customer2Id = ''
  let saleId = ''
  let storageLotId = ''
  let storageSaleId = ''
  const today = todayISO()

  beforeAll(async () => {
    ctx = await createContext('A')
    otherCtx = await createContext('B')

    customerId = (
      await createParty(ctx, { kind: 'customer', name: 'مشتری اول', phone: '09120000001', openingBalance: 0 })
    ).id
    customer2Id = (await createParty(ctx, { kind: 'customer', name: 'مشتری دوم', openingBalance: 5_000_000 })).id
    supplierId = (await createParty(ctx, { kind: 'supplier', name: 'بارفرست اول', openingBalance: -2_000_000 })).id
    partnerId = (await createParty(ctx, { kind: 'partner', name: 'شریک اول', openingBalance: 0 })).id
    await createProduct(ctx, { name: 'سیب', unit: 'kg', defaultCommissionBps: 500, defaultLaborPerKg: 2000 })
  })

  it('provisions a chart of accounts and records opening balances', async () => {
    const chart = await loadChart(db, ctx.orgId)
    expect(Object.keys(chart.byKey).length).toBeGreaterThan(20)
    expect(chart.money.length).toBe(2)
    // مشتری دوم ۵ میلیون بدهکار، فروشنده ۲ میلیون بستانکار
    expect(await partyNetBalance(db, ctx.orgId, customer2Id)).toBe(5_000_000)
    expect(await partyNetBalance(db, ctx.orgId, supplierId)).toBe(-2_000_000)
  })

  it('records a commission sale with two items, expense and partner share', async () => {
    const result = await createSale(ctx, {
      kind: 'commission',
      customerId,
      supplierId,
      date: today,
      saleType: 'credit',
      mode: 'net_weight',
      items: [
        {
          description: 'سیب گلاب',
          count: 0,
          grossWeightG: 1_000_000,
          tareWeightG: 0,
          netWeightG: 1_000_000,
          unitPrice: 100_000,
          commissionBps: 500,
          laborAmount: 2_000_000,
        },
        {
          description: 'سیب قرمز',
          count: 0,
          grossWeightG: 0,
          tareWeightG: 0,
          netWeightG: 500_000,
          unitPrice: 60_000,
          commissionBps: 500,
          laborAmount: 1_000_000,
        },
      ],
      expenses: [
        { title: 'کرایه', amount: 1_000_000, expenseDate: today, paymentMethod: 'cash', accountId: null, cheque: null },
      ],
      partners: [{ partnerId, shareBps: 2000 }],
      notes: 'یادداشت داخلی',
    })
    saleId = result.id
    expect(result.number).toBe(1)

    expect(await partyNetBalance(db, ctx.orgId, customerId)).toBe(130_000_000)
    expect(await partyNetBalance(db, ctx.orgId, supplierId)).toBe(-(119_500_000 + 2_000_000))
    expect(await partyNetBalance(db, ctx.orgId, partnerId)).toBe(-1_900_000)

    const chart = await loadChart(db, ctx.orgId)
    const cash = await accountTotals(db, ctx.orgId, chart.byKey.cash)
    expect(cash.credit - cash.debit).toBe(1_000_000)
    const commission = await accountTotals(db, ctx.orgId, chart.byKey.income_commission)
    expect(commission.credit).toBe(6_500_000)

    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
  })

  it('rejects a sale that references a party from another organization', async () => {
    await expect(createSale(otherCtx, tradeSale(customerId, today))).rejects.toThrow()
  })

  it('receives cash + cheque + transfer and clears the cheque into the bank', async () => {
    const chart = await loadChart(db, ctx.orgId)
    const bankId = chart.money.find((m) => m.subtype === 'bank')!.id

    await createSettlement(ctx, {
      kind: 'receipt',
      partyId: customerId,
      date: today,
      cashAmount: 20_000_000,
      chequeAmount: 30_000_000,
      transferAmount: 50_000_000,
      accountId: bankId,
      cheque: { chequeNo: '123456', bankName: 'بانک ملی', bankAccount: '', dueDate: today },
      description: 'تسویه بخشی از صافی',
    })

    expect(await partyNetBalance(db, ctx.orgId, customerId)).toBe(30_000_000)
    const cash = await accountTotals(db, ctx.orgId, chart.byKey.cash)
    expect(cash.debit - cash.credit).toBe(19_000_000)
    const inHand = await accountTotals(db, ctx.orgId, chart.byKey.cheques_in_hand)
    expect(inHand.debit).toBe(30_000_000)

    const cheques = await db.select().from(chequesTable).where(eq(chequesTable.orgId, ctx.orgId))
    const cheque = cheques[0]!
    expect(cheque.status).toBe('in_hand')

    // واگذاری به بانک → وصول
    await changeChequeStatus(ctx, cheque.id, { toStatus: 'deposited', date: today, accountId: bankId, note: '' })
    await expect(
      changeChequeStatus(ctx, cheque.id, { toStatus: 'deposited', date: today, accountId: bankId, note: '' }),
    ).rejects.toThrow()
    await changeChequeStatus(ctx, cheque.id, { toStatus: 'cleared', date: today, accountId: bankId, note: '' })

    const bank = await accountTotals(db, ctx.orgId, bankId)
    expect(bank.debit).toBe(80_000_000)
    const after = await accountTotals(db, ctx.orgId, chart.byKey.cheques_in_hand)
    expect(after.debit - after.credit).toBe(0)
    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
  })

  it('pays the supplier in cash', async () => {
    await createSettlement(ctx, {
      kind: 'payment',
      partyId: supplierId,
      date: today,
      cashAmount: 40_000_000,
      chequeAmount: 0,
      transferAmount: 0,
      accountId: null,
      cheque: null,
      description: '',
    })
    expect(await partyNetBalance(db, ctx.orgId, supplierId)).toBe(-(119_500_000 + 2_000_000 - 40_000_000))
  })

  it('buys into cold storage and sells part of the lot with true COGS', async () => {
    const purchase = await createPurchase(ctx, {
      kind: 'storage',
      supplierId,
      date: today,
      lotTitle: 'ماشین ۱۲ الف',
      productName: 'پرتقال',
      items: [
        {
          description: 'پرتقال تامسون',
          count: 0,
          grossWeightG: 1_020_000,
          tareWeightG: 20_000,
          netWeightG: 1_000_000,
          unitPrice: 50_000,
        },
      ],
      expenses: [
        {
          title: 'کرایهٔ حمل',
          amount: 2_000_000,
          expenseDate: today,
          paymentMethod: 'cash',
          accountId: null,
          cheque: null,
        },
      ],
      partners: [],
      notes: '',
    })
    expect(purchase.number).toBe(1)

    const lots = await db.select().from(lotsTable).where(eq(lotsTable.purchaseId, purchase.id))
    storageLotId = lots[0]!.id
    expect(lots[0]!.inboundWeightG).toBe(1_000_000)
    expect(lots[0]!.costTotal).toBe(52_000_000)
    expect(lots[0]!.avgCostPerKg).toBe(52_000)

    // فروش ۴۰۰ کیلوگرم، کیلویی ۸۰٬۰۰۰ ریال — نقدی
    const chart = await loadChart(db, ctx.orgId)
    const cashBefore = await accountTotals(db, ctx.orgId, chart.byKey.cash)
    const sale = await createSale(ctx, {
      kind: 'storage',
      customerId: customer2Id,
      lotId: storageLotId,
      date: today,
      saleType: 'cash',
      mode: 'net_weight',
      items: [
        {
          description: 'پرتقال',
          count: 0,
          grossWeightG: 0,
          tareWeightG: 0,
          netWeightG: 400_000,
          unitPrice: 80_000,
          commissionBps: 0,
          laborAmount: 0,
        },
      ],
      partners: [],
      notes: '',
    })
    storageSaleId = sale.id

    const detail = await getLotDetail(ctx.orgId, storageLotId)
    expect(detail?.lot.remainingWeightG).toBe(600_000)
    expect(detail?.lot.remainingCost).toBe(31_200_000)
    expect(detail?.lot.status).toBe('open')
    expect(detail?.sales.length).toBe(1)
    expect(detail?.sales[0]?.avgSalePricePerKg).toBe(80_000)

    // فروش نقدی: ماندهٔ مشتری تغییری نمی‌کند (بدهکار و بستانکار به یک مبلغ) و صندوق به مبلغ فروش بدهکار می‌شود
    expect(await partyNetBalance(db, ctx.orgId, customer2Id)).toBe(5_000_000)
    const cashAfterCashSale = await accountTotals(db, ctx.orgId, chart.byKey.cash)
    expect(cashAfterCashSale.debit - cashBefore.debit).toBe(32_000_000)

    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
  })

  it('prevents overselling the storage lot', async () => {
    await expect(
      createSale(ctx, {
        kind: 'storage',
        customerId: customer2Id,
        lotId: storageLotId,
        date: today,
        saleType: 'cash',
        mode: 'net_weight',
        items: [
          {
            description: 'پرتقال',
            count: 0,
            grossWeightG: 0,
            tareWeightG: 0,
            netWeightG: 700_000,
            unitPrice: 80_000,
            commissionBps: 0,
            laborAmount: 0,
          },
        ],
        partners: [],
        notes: '',
      }),
    ).rejects.toThrow('بیشتر')
  })

  it('voids the storage sale with a reversing entry and restores the lot', async () => {
    await voidSale(ctx, storageSaleId, 'اشتباه در وزن')
    const detail = await getLotDetail(ctx.orgId, storageLotId)
    expect(detail?.lot.remainingWeightG).toBe(1_000_000)
    expect(detail?.lot.remainingCost).toBe(52_000_000)
    expect(detail?.lot.status).toBe('open')

    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
    // مانده مشتری دوم فقط همان ۵ میلیون اولیه است
    expect(await partyNetBalance(db, ctx.orgId, customer2Id)).toBe(5_000_000)
  })

  it('keeps the trial balance, balance sheet and statements consistent', async () => {
    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
    expect(trial.totalDebit).toBe(trial.totalCredit)

    const sheet = await getBalanceSheet(ctx.orgId, today)
    expect(sheet.totalAssets).toBe(sheet.totalLiabilitiesAndEquity)

    const income = await getIncomeStatement(ctx.orgId, today, today)
    expect(income.netProfit).toBe(income.totalIncome - income.totalExpenses)

    const statement = await getPartyStatement(ctx.orgId, customerId)
    expect(statement?.closing).toBe(await partyNetBalance(db, ctx.orgId, customerId))
    expect(statement?.closing).toBe(30_000_000)

    const debtors = await getPartyBalances(ctx.orgId, 'customer')
    expect(debtors.find((d) => d.id === customerId)?.balance).toBe(30_000_000)

    const dash = await getDashboard(ctx.orgId)
    expect(dash.receivableTotal).toBe(35_000_000)
    expect(dash.cashTotal).toBe(-23_000_000)
    expect(dash.bankTotal).toBe(80_000_000)
    expect(dash.todaySalesCount).toBe(1)
    expect(dash.monthly).toHaveLength(6)
  })

  it('shows each party ledger balance in the party list (regression: the list used to read 0 for everyone)', async () => {
    // ماندهٔ فهرست (ساده و صفحه‌بندی‌شده) باید با خطوط دفتر و صورتحساب یکی باشد؛ مثبت = بدهکار به ما
    const [plain, paged] = await Promise.all([listParties(ctx.orgId, {}), listPartiesPage(ctx.orgId, { page: 1 })])
    for (const id of [customerId, supplierId, partnerId, customer2Id]) {
      const expected = await partyNetBalance(db, ctx.orgId, id)
      expect(plain.find((p) => p.id === id)?.net).toBe(expected)
      expect(paged.rows.find((p) => p.id === id)?.net).toBe(expected)
      expect((await getPartyStatement(ctx.orgId, id))?.closing).toBe(expected)
    }
    // مقدار مشخص، تا «همه صفر» هم نتواند تست را سبز کند (همان عددی که صورتحساب مشتری در همین مرحله دارد)
    expect(plain.find((p) => p.id === customerId)?.net).toBe(30_000_000)
    expect(plain.find((p) => p.id === supplierId)?.net).toBeLessThan(0)
    // فیلتر مانده را به‌هم نمی‌زند و صفحه‌بندی کل را پوشش می‌دهد
    const customers = await listParties(ctx.orgId, { kind: 'customer', onlyActive: true })
    expect(customers.length).toBeGreaterThan(0)
    expect(customers.every((c) => c.kind === 'customer' && c.isActive)).toBe(true)
    expect(customers.find((c) => c.id === customerId)?.net).toBe(30_000_000)
    expect(paged.total).toBe(plain.length)
  })

  it('rejects voiding twice', async () => {
    await expect(voidSale(ctx, storageSaleId, 'دوباره')).rejects.toThrow()
    const row = (await db.select().from(salesTable).where(eq(salesTable.id, storageSaleId)))[0]
    expect(row?.status).toBe('void')
    expect(row?.voidEntryId).toBeTruthy()
    expect(row?.journalEntryId).toBeTruthy()
    expect(row?.voidEntryId).not.toBe(row?.journalEntryId)
  })

  it('transfers between bank and cash and records a general expense', async () => {
    const chart = await loadChart(db, ctx.orgId)
    const bankId = chart.money.find((m) => m.subtype === 'bank')!.id
    const cashId = chart.money.find((m) => m.subtype === 'cash')!.id
    const bankBefore = await accountTotals(db, ctx.orgId, bankId)
    const cashBefore = await accountTotals(db, ctx.orgId, cashId)

    await createTransfer(ctx, {
      date: today,
      fromAccountId: bankId,
      toAccountId: cashId,
      amount: 5_000_000,
      description: 'تنخواه دفتر',
    })
    const bankAfter = await accountTotals(db, ctx.orgId, bankId)
    expect(bankAfter.credit - bankBefore.credit).toBe(5_000_000)
    const cashAfter = await accountTotals(db, ctx.orgId, cashId)
    expect(cashAfter.debit - cashBefore.debit).toBe(5_000_000)

    await createCashEntry(ctx, {
      kind: 'general_expense',
      title: 'اجارهٔ دفتر',
      amount: 1_200_000,
      date: today,
      accountId: cashId,
      partyId: null,
      description: '',
    })
    const cashFinal = await accountTotals(db, ctx.orgId, cashId)
    expect(cashFinal.credit - cashAfter.credit).toBe(1_200_000)
    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
  })

  it('records a loan with equal installments and pays the first one', async () => {
    const chart = await loadChart(db, ctx.orgId)
    const bankId = chart.money.find((m) => m.subtype === 'bank')!.id
    const { id: loanId } = await createLoan(ctx, {
      title: 'وام سرمایه در گردش',
      lender: 'بانک ملت',
      principal: 12_000_000,
      installmentCount: 3,
      interestTotal: 3_000_000,
      accountId: bankId,
      date: today,
      firstDueDate: addMonthsISO(today, 1),
      description: '',
    })

    const installments = await db
      .select()
      .from(installmentsTable)
      .where(eq(installmentsTable.loanId, loanId))
      .orderBy(asc(installmentsTable.seq))
    expect(installments.length).toBe(3)
    const totalPayable = installments.reduce((sum, i) => sum + i.principalAmount + i.interestAmount, 0)
    expect(totalPayable).toBe(15_000_000)
    const first = installments[0]!
    expect(first.principalAmount + first.interestAmount).toBe(5_000_000)

    const loanBefore = await accountTotals(db, ctx.orgId, chart.byKey.loan)
    expect(loanBefore.credit - loanBefore.debit).toBe(12_000_000)

    await payLoanInstallment(ctx, first.id, {
      date: today,
      amount: first.principalAmount + first.interestAmount,
    })
    await expect(payLoanInstallment(ctx, first.id, { date: today, amount: 5_000_000 })).rejects.toThrow()

    const loanAfter = await accountTotals(db, ctx.orgId, chart.byKey.loan)
    expect(loanAfter.credit - loanAfter.debit).toBe(12_000_000 - first.principalAmount)
    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
  })

  it('blocks voiding a storage purchase after a sale, then allows it once the sale is voided', async () => {
    const purchase = await createPurchase(ctx, {
      kind: 'storage',
      supplierId,
      date: today,
      lotTitle: 'ماشین ۱۲ ب',
      productName: 'سیب',
      items: [
        {
          description: 'سیب درجه یک',
          count: 0,
          grossWeightG: 500_000,
          tareWeightG: 0,
          netWeightG: 500_000,
          unitPrice: 40_000,
        },
      ],
      expenses: [],
      partners: [],
      notes: '',
    })
    const lot = (await db.select().from(lotsTable).where(eq(lotsTable.purchaseId, purchase.id)))[0]!
    expect(lot.costTotal).toBe(20_000_000)

    const sale = await createSale(ctx, {
      kind: 'storage',
      customerId,
      lotId: lot.id,
      date: today,
      saleType: 'cash',
      mode: 'net_weight',
      items: [
        {
          description: 'سیب',
          count: 0,
          grossWeightG: 0,
          tareWeightG: 0,
          netWeightG: 100_000,
          unitPrice: 60_000,
          commissionBps: 0,
          laborAmount: 0,
        },
      ],
      partners: [],
      notes: '',
    })

    await expect(voidPurchase(ctx, purchase.id, 'اشتباه در ثبت')).rejects.toThrow()
    await voidSale(ctx, sale.id, 'اصلاح وزن')
    await voidPurchase(ctx, purchase.id, 'اشتباه در ثبت خرید')

    const lotAfter = (await db.select().from(lotsTable).where(eq(lotsTable.id, lot.id)))[0]!
    expect(lotAfter.status).toBe('closed')
    expect(lotAfter.remainingWeightG).toBe(0)
    expect(lotAfter.remainingCost).toBe(0)
    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
  })

  it('voids a settlement and cancels its cheques', async () => {
    const before = await partyNetBalance(db, ctx.orgId, customerId)
    const { id: settlementId } = await createSettlement(ctx, {
      kind: 'receipt',
      partyId: customerId,
      date: today,
      cashAmount: 0,
      chequeAmount: 12_000_000,
      transferAmount: 0,
      accountId: null,
      cheques: [
        {
          chequeNo: '700001',
          bankName: 'بانک ملت',
          bankAccount: '',
          dueDate: addDaysISO(today, 10),
          amount: 7_000_000,
        },
        {
          chequeNo: '700002',
          bankName: 'بانک ملت',
          bankAccount: '',
          dueDate: addDaysISO(today, 20),
          amount: 5_000_000,
        },
      ],
      description: 'دسته‌چک',
    })
    expect(await partyNetBalance(db, ctx.orgId, customerId)).toBe(before - 12_000_000)

    const cheques = await db.select().from(chequesTable).where(eq(chequesTable.settlementId, settlementId))
    expect(cheques).toHaveLength(2)

    await voidSettlement(ctx, settlementId, 'ثبت تکراری')
    expect(await partyNetBalance(db, ctx.orgId, customerId)).toBe(before)
    for (const cheque of cheques) {
      const row = (await db.select().from(chequesTable).where(eq(chequesTable.id, cheque.id)))[0]
      expect(row?.status).toBe('canceled')
    }
    const doc = (await db.select().from(settlementsTable).where(eq(settlementsTable.id, settlementId)))[0]
    expect(doc?.status).toBe('void')
    expect(doc?.voidEntryId).toBeTruthy()

    // چک ابطال‌شده در جریان ابطال سند قابل برگشت نیست و سند هم فقط یک بار ابطال می‌شود
    await expect(undoChequeEvent(ctx, cheques[0]!.id, 'برگرداندن اشتباه')).rejects.toThrow()
    await expect(voidSettlement(ctx, settlementId, 'دوباره')).rejects.toThrow()
    expect((await getTrialBalance(ctx.orgId)).balanced).toBe(true)
  })

  it('refuses to void a settlement whose cheque is already in collection', async () => {
    const { id: settlementId } = await createSettlement(ctx, {
      kind: 'receipt',
      partyId: customerId,
      date: today,
      cashAmount: 0,
      chequeAmount: 3_000_000,
      transferAmount: 0,
      accountId: null,
      cheque: { chequeNo: '800001', bankName: 'بانک ملت', bankAccount: '', dueDate: addDaysISO(today, 30) },
      description: '',
    })
    const chart = await loadChart(db, ctx.orgId)
    const bankId = chart.money.find((m) => m.subtype === 'bank')!.id
    const cheque = (await db.select().from(chequesTable).where(eq(chequesTable.settlementId, settlementId)))[0]!
    await changeChequeStatus(ctx, cheque.id, { toStatus: 'deposited', date: today, accountId: bankId, note: '' })

    await expect(voidSettlement(ctx, settlementId, 'ابطال تسویه')).rejects.toThrow()
    const doc = (await db.select().from(settlementsTable).where(eq(settlementsTable.id, settlementId)))[0]
    expect(doc?.status).toBe('posted')

    // برگرداندن تغییر وضعیت چک، سپس ابطال سند ممکن می‌شود
    await undoChequeEvent(ctx, cheque.id, 'واگذاری اشتباه')
    expect((await db.select().from(chequesTable).where(eq(chequesTable.id, cheque.id)))[0]?.status).toBe('in_hand')
    await voidSettlement(ctx, settlementId, 'ابطال تسویه')
  })

  it('voids a transfer and a cash entry with reversing entries', async () => {
    const chart = await loadChart(db, ctx.orgId)
    const bankId = chart.money.find((m) => m.subtype === 'bank')!.id
    const cashId = chart.money.find((m) => m.subtype === 'cash')!.id
    const bankBefore = await accountTotals(db, ctx.orgId, bankId)
    const cashBefore = await accountTotals(db, ctx.orgId, cashId)

    const transfer = await createTransfer(ctx, {
      date: today,
      fromAccountId: bankId,
      toAccountId: cashId,
      amount: 2_000_000,
      description: '',
    })
    expect((await accountTotals(db, ctx.orgId, bankId)).credit).toBe(bankBefore.credit + 2_000_000)
    await voidTransfer(ctx, transfer.id, 'انتقال اشتباه')
    // سند معکوس: بدهکار بانک / بستانکار صندوق → ماندهٔ خالص هر دو حساب به قبل برمی‌گردد
    const bankAfter = await accountTotals(db, ctx.orgId, bankId)
    expect(bankAfter.debit).toBe(bankBefore.debit + 2_000_000)
    expect(bankAfter.credit).toBe(bankBefore.credit + 2_000_000)
    const cashAfterVoid = await accountTotals(db, ctx.orgId, cashId)
    expect(cashAfterVoid.debit).toBe(cashBefore.debit + 2_000_000)
    expect(cashAfterVoid.credit).toBe(cashBefore.credit + 2_000_000)
    expect(cashAfterVoid.debit - cashAfterVoid.credit).toBe(cashBefore.debit - cashBefore.credit)
    const transferRow = (await db.select().from(transfersTable).where(eq(transfersTable.id, transfer.id)))[0]
    expect(transferRow?.status).toBe('void')
    expect(transferRow?.voidEntryId).toBeTruthy()

    const entry = await createCashEntry(ctx, {
      kind: 'general_expense',
      title: 'خرید لوازم',
      amount: 800_000,
      date: today,
      accountId: cashId,
      partyId: null,
      description: '',
    })
    await voidCashEntry(ctx, entry.id, 'هزینهٔ اشتباه')
    const cashFinal = await accountTotals(db, ctx.orgId, cashId)
    expect(cashFinal.debit - cashFinal.credit).toBe(cashBefore.debit - cashBefore.credit)
    const entryRow = (await db.select().from(cashEntriesTable).where(eq(cashEntriesTable.id, entry.id)))[0]
    expect(entryRow?.status).toBe('void')
    expect(entryRow?.voidEntryId).toBeTruthy()

    await expect(voidCashEntry(ctx, entry.id, 'دوباره')).rejects.toThrow()
    await expect(voidTransfer(ctx, transfer.id, 'دوباره')).rejects.toThrow()
    expect((await getTrialBalance(ctx.orgId)).balanced).toBe(true)
  })

  it('reverts an installment payment and then voids the loan', async () => {
    const chart = await loadChart(db, ctx.orgId)
    const bankId = chart.money.find((m) => m.subtype === 'bank')!.id
    const loanBefore = await accountTotals(db, ctx.orgId, chart.byKey.loan)

    const { id: loanId } = await createLoan(ctx, {
      title: 'وام آزمایشی',
      lender: 'بانک صادقات',
      principal: 6_000_000,
      installmentCount: 2,
      interestTotal: 1_000_000,
      accountId: bankId,
      date: today,
      firstDueDate: addMonthsISO(today, 1),
      description: '',
    })
    const installments = await db
      .select()
      .from(installmentsTable)
      .where(eq(installmentsTable.loanId, loanId))
      .orderBy(asc(installmentsTable.seq))
    const first = installments[0]!

    await payLoanInstallment(ctx, first.id, { date: today, amount: first.principalAmount + first.interestAmount })
    // تا وقتی قسطی پرداخت شده، ابطال تسهیلات ممکن نیست
    await expect(voidLoan(ctx, loanId, 'ابطال تسهیلات')).rejects.toThrow()

    await undoInstallmentPayment(ctx, first.id, 'پرداخت اشتباه')
    expect((await db.select().from(installmentsTable).where(eq(installmentsTable.id, first.id)))[0]?.status).toBe(
      'pending',
    )

    await voidLoan(ctx, loanId, 'وام اشتباه')
    const loanRow = (await db.select().from(loansTable).where(eq(loansTable.id, loanId)))[0]
    expect(loanRow?.status).toBe('void')
    const afterRows = await db.select().from(installmentsTable).where(eq(installmentsTable.loanId, loanId))
    expect(afterRows.every((row) => row.status === 'void')).toBe(true)
    const loanAfter = await accountTotals(db, ctx.orgId, chart.byKey.loan)
    expect(loanAfter.credit - loanAfter.debit).toBe(loanBefore.credit - loanBefore.debit)
    expect((await getTrialBalance(ctx.orgId)).balanced).toBe(true)
  })

  it('shares a sale through a hashed, revocable public link', async () => {
    const token = await regenerateShareToken(ctx, saleId)
    const stored = (
      await db.select({ shareToken: salesTable.shareToken }).from(salesTable).where(eq(salesTable.id, saleId))
    )[0]?.shareToken
    // فقط هش توکن ذخیره می‌شود
    expect(stored).toMatch(/^[a-f0-9]{64}$/)
    expect(stored).not.toBe(token)

    const shared = await getSharedSale(token)
    expect(shared?.sale.number).toBe(1)
    expect(shared?.sale.netTotal).toBe(130_000_000)
    // نمای عمومی: کارمزد، مخارج، یادداشت و بهای تمام‌شده ارسال نمی‌شود
    expect(shared?.sale).not.toHaveProperty('commissionTotal')
    expect(shared?.sale).not.toHaveProperty('notes')
    expect(shared).not.toHaveProperty('expenses')
    expect(Object.keys(shared?.sale ?? {})).not.toContain('cogs')

    expect(await getSharedSale('not-a-valid-token')).toBeNull()
    const second = await regenerateShareToken(ctx, saleId)
    // لینک قبلی با ساخت لینک جدید باطل می‌شود
    expect(await getSharedSale(token)).toBeNull()
    await revokeShareToken(ctx, saleId)
    expect(await getSharedSale(second)).toBeNull()
  })

  it('paginates lists and keeps organizations isolated', async () => {
    const page = await listSales(ctx.orgId, { page: 1, pageSize: 2 })
    expect(page.rows).toHaveLength(2)
    expect(page.pageSize).toBe(2)
    expect(page.total).toBe(3)
    expect(page.totalPages).toBe(2)
    const second = await listSales(ctx.orgId, { page: 2, pageSize: 2 })
    expect(second.rows).toHaveLength(1)
    expect(second.rows[0]?.id).not.toBe(page.rows[0]?.id)
    // جمع مبلغ فقط اسناد معتبر را می‌شمارد و برای همهٔ نتایج است، نه فقط همان صفحه
    expect(page.postedTotal).toBe(130_000_000)
    expect(second.postedTotal).toBe(130_000_000)

    expect((await listSales(otherCtx.orgId)).total).toBe(0)
    // مجموعهٔ دیگر حتی برای خواندن هم به این سند دسترسی ندارد
    expect(await getSaleDetail(otherCtx.orgId, saleId)).toBeNull()
  })
})

/* ────────────────────────── کنترل دسترسی ────────────────────────── */

describe.skipIf(!run)('access control (real database)', () => {
  let owner: SessionContext
  let stranger: SessionContext
  let seller: SessionContext
  let cashier: SessionContext
  let customerId = ''
  let saleId = ''
  let tradeSaleId = ''
  const today = todayISO()

  beforeAll(async () => {
    owner = await createContext('ACL')
    stranger = await createContext('OTHER')
    seller = await addMember(owner, 'فروشنده', 'seller')
    cashier = await addMember(owner, 'صندوق‌دار', 'cashier')
    customerId = (await createParty(owner, { kind: 'customer', name: 'مشتری ACL', openingBalance: 0 })).id
    const supplier = await createParty(owner, { kind: 'supplier', name: 'تأمین‌کنندهٔ ACL', openingBalance: 0 })

    // خرید آزاد ۵۰ کیلو × ۵۰٬۰۰۰ = ۲٬۵۰۰٬۰۰۰ ریال موجودی کالا تا بهای تمام‌شدهٔ دستی مجاز باشد
    await createPurchase(owner, {
      kind: 'trade',
      supplierId: supplier.id,
      date: today,
      items: [
        { description: 'بار ACL', count: 0, grossWeightG: 0, tareWeightG: 0, netWeightG: 50_000, unitPrice: 50_000 },
      ],
      expenses: [],
      partners: [],
      notes: '',
    })

    // فروشنده (بدون costs.manage) بهای تمام‌شده را می‌فرستد ولی نادیده گرفته می‌شود
    const sellerSale = await createSale(seller, tradeSale(customerId, today, { costTotal: 40_000_000 }))
    saleId = sellerSale.id
    const ownerSale = await createSale(owner, tradeSale(customerId, today, { costTotal: 2_000_000 }))
    tradeSaleId = ownerSale.id
  })

  it('refuses a manual cost larger than the inventory balance', async () => {
    // موجودی کالا اکنون ۵۰۰٬۰۰۰ ریال است؛ ۱٬۰۰۰٬۰۰۰ ریال بهای تمام‌شده آن را منفی می‌کند
    await expect(createSale(owner, tradeSale(customerId, today, { costTotal: 1_000_000 }))).rejects.toThrow('موجودی')
  })

  it('ignores a manual cost from users without the cost permission', async () => {
    const sellerRow = (await db.select().from(salesTable).where(eq(salesTable.id, saleId)))[0]
    expect(sellerRow?.costTotal).toBe(0)
    const ownerRow = (await db.select().from(salesTable).where(eq(salesTable.id, tradeSaleId)))[0]
    expect(ownerRow?.costTotal).toBe(2_000_000)
  })

  it('blocks voiding and sharing without the matching permissions', async () => {
    await expect(voidSale(seller, saleId, 'دلیل آزمایشی')).rejects.toBeInstanceOf(ForbiddenError)
    await expect(voidSale(cashier, saleId, 'دلیل آزمایشی')).rejects.toBeInstanceOf(ForbiddenError)
    await expect(regenerateShareToken(seller, saleId)).rejects.toBeInstanceOf(ForbiddenError)

    // صندوق‌دار مجوز اشتراک دارد
    const token = await regenerateShareToken(cashier, saleId)
    expect(token.length).toBeGreaterThan(20)

    // مجموعهٔ دیگر به این سند دسترسی ندارد
    await expect(regenerateShareToken(stranger, saleId)).rejects.toThrow()
    await expect(voidSale(stranger, saleId, 'دلیل آزمایشی')).rejects.toThrow()
    expect((await db.select().from(salesTable).where(eq(salesTable.id, saleId)))[0]?.status).toBe('posted')
  })

  it('requires the finance permission to post an opening balance', async () => {
    const base = { kind: 'customer' as const, name: 'مشتری آزمایشی', phone: '', nationalId: '', address: '', note: '' }
    // مدیریت طرف‌حساب بدون مجوز مالی: ثبت طرف‌حساب آزاد است ولی ماندهٔ اولیه (سند دفتر کل) نه
    const partyManagerOnly: SessionContext = { ...cashier, permissions: ['parties.manage'] }
    await expect(createParty(partyManagerOnly, { ...base, openingBalance: 100_000 })).rejects.toBeInstanceOf(
      ForbiddenError,
    )
    await createParty(partyManagerOnly, { ...base, openingBalance: 0 })
    // با مجوز مالی، ماندهٔ اولیه ثبت می‌شود
    await createParty(cashier, { ...base, name: 'مشتری با مانده', openingBalance: 100_000 })
  })

  it('blocks party management for roles without parties.manage', async () => {
    await expect(
      createParty(seller, {
        kind: 'customer',
        name: 'مشتری فروشنده',
        phone: '',
        nationalId: '',
        address: '',
        note: '',
        openingBalance: 0,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('rejects a product owned by another organization', async () => {
    const foreign = await createProduct(stranger, {
      name: 'کالای مجموعهٔ دیگر',
      unit: 'kg',
      defaultCommissionBps: 0,
      defaultLaborPerKg: 0,
    })
    await expect(
      createSale(
        owner,
        tradeSale(customerId, today, { items: [{ ...ITEM, productId: foreign.id, commissionBps: 0, laborAmount: 0 }] }),
      ),
    ).rejects.toThrow()
    expect((await db.select().from(productsTable).where(eq(productsTable.orgId, stranger.orgId))).length).toBe(1)
  })

  it('prevents changing the kind of a party that already has postings', async () => {
    const party = (await db.select().from(salesTable).where(eq(salesTable.id, saleId)))[0]!
    const current = (await getPartyStatement(owner.orgId, party.customerId))?.party
    expect(current).toBeTruthy()
    const input = {
      kind: 'supplier' as const,
      name: current!.name,
      phone: current!.phone ?? '',
      nationalId: '',
      address: '',
      note: '',
      openingBalance: 0,
    }
    await expect(updateParty(owner, current!.id, input)).rejects.toThrow()
    // تغییر فقط نام، بدون تغییر نوع، مجاز است
    await updateParty(owner, current!.id, { ...input, kind: 'customer' })
  })

  it('blocks user management for roles without users.manage', async () => {
    await expect(
      updateMember(cashier, { membershipId: seller.membershipId, role: 'viewer', isActive: true }),
    ).rejects.toBeInstanceOf(ForbiddenError)
    await expect(inviteMember(seller, { email: 'someone@example.com', role: 'viewer' })).rejects.toBeInstanceOf(
      ForbiddenError,
    )
  })
})

/* ────────────────────────── دعوت‌ها و مالکیت ────────────────────────── */

describe.skipIf(!run)('invitations, membership and ownership (real database)', () => {
  let owner: SessionContext
  let admin: SessionContext
  let invitedToken = ''
  const invitedEmail = `invited.${randomUUID()}@example.com`

  beforeAll(async () => {
    owner = await createContext('INV')
    admin = await addMember(owner, 'مدیر', 'admin')
  })

  it('invites a new email and stores only a hash of the token', async () => {
    const result = await inviteMember(owner, { email: invitedEmail.toUpperCase(), role: 'accountant' })
    expect(result.mode).toBe('invited')
    if (result.mode !== 'invited') return
    expect(result.email).toBe(invitedEmail)
    invitedToken = result.token

    const row = (await db.select().from(invitationsTable).where(eq(invitationsTable.orgId, owner.orgId)))[0]
    expect(row?.tokenHash).toMatch(/^[a-f0-9]{64}$/)
    expect(row?.tokenHash).not.toContain(result.token)
    expect(row?.role).toBe('accountant')

    const preview = await peekInvitation(result.token)
    expect(preview?.orgName).toBe(owner.orgName)
    expect(preview?.email).toBe(invitedEmail)
    expect(preview?.role).toBe('accountant')
  })

  it('accepts the invitation only with the invited email and only once', async () => {
    const invitee = await createUser('دعوت‌شده', invitedEmail)
    await expect(
      db.transaction((tx) =>
        acceptInvitation(tx, { token: invitedToken, userId: invitee.id, email: 'someone-else@test.local' }),
      ),
    ).rejects.toThrow()

    const accepted = await db.transaction((tx) =>
      acceptInvitation(tx, { token: invitedToken, userId: invitee.id, email: invitedEmail }),
    )
    expect(accepted.orgId).toBe(owner.orgId)
    // توکن یک‌بارمصرف است
    await expect(
      db.transaction((tx) => acceptInvitation(tx, { token: invitedToken, userId: invitee.id, email: invitedEmail })),
    ).rejects.toThrow()

    expect(await peekInvitation(invitedToken)).toBeNull()
    expect(await listInvitations(owner.orgId)).toHaveLength(0)
    const memberships = await db.select().from(membershipsTable).where(eq(membershipsTable.userId, invitee.id))
    expect(memberships).toHaveLength(1)
    expect(memberships[0]?.role).toBe('accountant')
    expect(memberships[0]?.isActive).toBe(true)
  })

  it('invalidates an older pending invitation for the same email', async () => {
    const email = `dup.${randomUUID()}@example.com`
    const first = await inviteMember(owner, { email, role: 'viewer' })
    const second = await inviteMember(owner, { email, role: 'seller' })
    if (first.mode !== 'invited' || second.mode !== 'invited') throw new Error('expected invitations')
    expect(await peekInvitation(first.token)).toBeNull()
    expect((await peekInvitation(second.token))?.role).toBe('seller')
    await revokeInvitation(owner, (await listInvitations(owner.orgId))[0]!.id)
  })

  it('revokes a pending invitation', async () => {
    const email = `revoke.${randomUUID()}@example.com`
    const result = await inviteMember(owner, { email, role: 'viewer' })
    if (result.mode !== 'invited') throw new Error('expected invitation')
    // این مجموعه دعوت‌های استفاده‌شدهٔ قبلی هم دارد؛ ردیف همین ایمیل انتخاب می‌شود
    const row = (
      await db
        .select()
        .from(invitationsTable)
        .where(and(eq(invitationsTable.orgId, owner.orgId), eq(invitationsTable.email, email)))
    )[0]!
    expect(row.acceptedAt).toBeNull()

    // مجموعهٔ دیگر نمی‌تواند دعوت این مجموعه را لغو کند
    const stranger = await createContext('INV-OTHER')
    await expect(revokeInvitation(stranger, row.id)).rejects.toThrow()

    await revokeInvitation(owner, row.id)
    expect(await peekInvitation(result.token)).toBeNull()
    expect(await listInvitations(owner.orgId)).toHaveLength(0)
  })

  it('reactivates a deactivated member instead of duplicating the membership', async () => {
    await updateMember(owner, { membershipId: admin.membershipId, role: 'admin', isActive: false })
    expect(
      (await db.select().from(membershipsTable).where(eq(membershipsTable.id, admin.membershipId)))[0]?.isActive,
    ).toBe(false)

    const again = await inviteMember(owner, { email: admin.userEmail, role: 'accountant' })
    expect(again.mode).toBe('added')
    const row = (await db.select().from(membershipsTable).where(eq(membershipsTable.id, admin.membershipId)))[0]
    expect(row?.role).toBe('accountant')
    expect(row?.isActive).toBe(true)
    expect((await db.select().from(membershipsTable).where(eq(membershipsTable.userId, admin.userId))).length).toBe(1)

    // عضو فعال تکراری قابل افزودن نیست
    await expect(inviteMember(owner, { email: admin.userEmail, role: 'admin' })).rejects.toThrow()
  })

  it('protects the owner role and transfers ownership only from the owner', async () => {
    // نقش مالک با updateMember قابل تغییر نیست
    await expect(
      updateMember(owner, { membershipId: owner.membershipId, role: 'admin', isActive: true }),
    ).rejects.toThrow()
    // غیر مالک نمی‌تواند مالکیت را واگذار کند
    await expect(transferOwnership(admin, { membershipId: owner.membershipId })).rejects.toBeInstanceOf(ForbiddenError)

    await transferOwnership(owner, { membershipId: admin.membershipId })
    const rows = await db.select().from(membershipsTable).where(eq(membershipsTable.orgId, owner.orgId))
    const byId = new Map(rows.map((row) => [row.id, row.role]))
    expect(byId.get(admin.membershipId)).toBe('owner')
    expect(byId.get(owner.membershipId)).toBe('admin')
    // هر مجموعه دقیقاً یک مالک دارد
    expect(rows.filter((row) => row.role === 'owner')).toHaveLength(1)
  })
})

/* ────────────────────────── قفل دوره ────────────────────────── */

describe.skipIf(!run)('period lock (real database)', () => {
  let owner: SessionContext
  let oldSaleId = ''
  const today = todayISO()
  const oldDate = addDaysISO(today, -3)

  beforeAll(async () => {
    owner = await createContext('LOCK')
    const customer = await createParty(owner, { kind: 'customer', name: 'مشتری قفل', openingBalance: 0 })
    oldSaleId = (await createSale(owner, tradeSale(customer.id, oldDate))).id
  })

  it('rejects locking a period that includes today or the future', async () => {
    await expect(setPeriodLock(owner, { closedBefore: today })).rejects.toThrow()
    await expect(setPeriodLock(owner, { closedBefore: addDaysISO(today, 5) })).rejects.toThrow()
  })

  it('blocks posting and voiding inside the locked period, even for the owner', async () => {
    const customer = (await db.select().from(salesTable).where(eq(salesTable.id, oldSaleId)))[0]!
    await setPeriodLock(owner, { closedBefore: addDaysISO(today, -1) })

    await expect(createSale(owner, tradeSale(customer.customerId, oldDate))).rejects.toThrow('قفل')
    await expect(voidSale(owner, oldSaleId, 'دلیل آزمایشی')).rejects.toThrow('قفل')
    await expect(
      createSettlement(owner, {
        kind: 'receipt',
        partyId: customer.customerId,
        date: oldDate,
        cashAmount: 1_000,
        chequeAmount: 0,
        transferAmount: 0,
        accountId: null,
      }),
    ).rejects.toThrow('قفل')

    // روز جاری باز است
    const fresh = await createSale(owner, tradeSale(customer.customerId, today))
    expect(fresh.number).toBeGreaterThan(1)
  })

  it('reopens the period and then allows voiding', async () => {
    await setPeriodLock(owner, { closedBefore: null })
    await voidSale(owner, oldSaleId, 'پس از باز شدن دوره')
    expect((await db.select().from(salesTable).where(eq(salesTable.id, oldSaleId)))[0]?.status).toBe('void')
    expect((await getTrialBalance(owner.orgId)).balanced).toBe(true)
  })
})
