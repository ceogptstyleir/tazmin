/**
 * تست یکپارچهٔ چرخهٔ کامل حسابداری روی دیتابیس واقعی.
 * اجرا: RUN_DB_TESTS=1 DATABASE_URL=mysql://root@127.0.0.1:3307/tazmin_test npx vitest run tests/integration.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import {
  user,
  cheques as chequesTable,
  storageLots as lotsTable,
  sales as salesTable,
  loanInstallments as installmentsTable,
} from '@/lib/db/schema'
import { provisionOrganization } from '@/lib/services/org'
import { createParty, createProduct, getPartyStatement } from '@/lib/services/parties'
import { createSale, voidSale } from '@/lib/services/sales'
import { createPurchase, voidPurchase } from '@/lib/services/purchases'
import {
  changeChequeStatus,
  createCashEntry,
  createLoan,
  createSettlement,
  createTransfer,
  payLoanInstallment,
} from '@/lib/services/finance'
import { getLotDetail } from '@/lib/services/storage'
import { getBalanceSheet, getDashboard, getIncomeStatement, getPartyBalances, getTrialBalance } from '@/lib/services/reports'
import { accountTotals, loadChart, partyNetBalance } from '@/lib/accounting/ledger'
import { rolePermissions, type Permission, type Role } from '@/lib/domain'
import type { SessionContext } from '@/lib/auth-guards'
import { addMonthsISO, todayISO } from '@/lib/dates'

const run = process.env.RUN_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)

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

  async function makeContext(label: string): Promise<SessionContext> {
    const userId = randomUUID()
    await db.insert(user).values({ id: userId, name: `${label} owner`, email: `${userId}@test.local` })
    const { orgId } = await db.transaction(async (tx) => provisionOrganization(tx, { userId, orgName: `مجموعه ${label}` }))
    return {
      userId,
      userName: `${label} owner`,
      userEmail: `${userId}@test.local`,
      orgId,
      orgName: `مجموعه ${label}`,
      role: 'owner' as Role,
      permissions: rolePermissions.owner as readonly Permission[],
      membershipId: randomUUID(),
    }
  }

  beforeAll(async () => {
    ctx = await makeContext('A')
    otherCtx = await makeContext('B')

    customerId = (await createParty(ctx, { kind: 'customer', name: 'مشتری اول', phone: '09120000001', openingBalance: 0 })).id
    customer2Id = (await createParty(ctx, { kind: 'customer', name: 'مشتری دوم', openingBalance: 5_000_000 })).id
    supplierId = (await createParty(ctx, { kind: 'supplier', name: 'بارفرست اول', openingBalance: -2_000_000 })).id
    partnerId = (await createParty(ctx, { kind: 'partner', name: 'شریک اول', openingBalance: 0 })).id
    await createProduct(ctx, { name: 'سیب', unit: 'kg', defaultCommissionBps: 500, defaultLaborPerKg: 2000 })
  })

  afterAll(async () => {
    await pool.end()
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
        { description: 'سیب گلاب', count: 0, grossWeightG: 1_000_000, tareWeightG: 0, netWeightG: 1_000_000, unitPrice: 100_000, commissionBps: 500, laborAmount: 2_000_000 },
        { description: 'سیب قرمز', count: 0, grossWeightG: 0, tareWeightG: 0, netWeightG: 500_000, unitPrice: 60_000, commissionBps: 500, laborAmount: 1_000_000 },
      ],
      expenses: [{ title: 'کرایه', amount: 1_000_000, expenseDate: today, paymentMethod: 'cash', accountId: null, cheque: null }],
      partners: [{ partnerId, shareBps: 2000 }],
      notes: '',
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
    await expect(
      createSale(otherCtx, {
        kind: 'commission',
        customerId,
        supplierId,
        date: today,
        saleType: 'credit',
        mode: 'net_weight',
        items: [{ description: 'x', count: 0, grossWeightG: 0, tareWeightG: 0, netWeightG: 1000, unitPrice: 1000, commissionBps: 0, laborAmount: 0 }],
        expenses: [],
        partners: [],
        notes: '',
      }),
    ).rejects.toThrow()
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
      items: [{ description: 'پرتقال تامسون', count: 0, grossWeightG: 1_020_000, tareWeightG: 20_000, netWeightG: 1_000_000, unitPrice: 50_000 }],
      expenses: [{ title: 'کرایهٔ حمل', amount: 2_000_000, expenseDate: today, paymentMethod: 'cash', accountId: null, cheque: null }],
      partners: [],
      notes: '',
    })
    expect(purchase.number).toBe(1)

    const lots = await db.select().from(lotsTable).where(eq(lotsTable.purchaseId, purchase.id))
    storageLotId = lots[0]!.id
    expect(lots[0]!.inboundWeightG).toBe(1_000_000)
    expect(lots[0]!.costTotal).toBe(52_000_000)
    expect(lots[0]!.avgCostPerKg).toBe(52_000)

    // فروش ۴۰۰ کیلوگرم، کیلویی ۸۰٬۰۰۰ ریال
    const sale = await createSale(ctx, {
      kind: 'storage',
      customerId: customer2Id,
      lotId: storageLotId,
      date: today,
      saleType: 'cash',
      mode: 'net_weight',
      items: [{ description: 'پرتقال', count: 0, grossWeightG: 0, tareWeightG: 0, netWeightG: 400_000, unitPrice: 80_000, commissionBps: 0, laborAmount: 0 }],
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
        items: [{ description: 'پرتقال', count: 0, grossWeightG: 0, tareWeightG: 0, netWeightG: 700_000, unitPrice: 80_000, commissionBps: 0, laborAmount: 0 }],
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

    const dash = await getDashboard(ctx.orgId, today, today)
    expect(dash.receivableTotal).toBe(35_000_000)
    expect(dash.cashTotal).toBe(-23_000_000)
    expect(dash.bankTotal).toBe(80_000_000)
    expect(dash.todaySalesCount).toBe(1)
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
    await expect(
      payLoanInstallment(ctx, first.id, { date: today, amount: 5_000_000 }),
    ).rejects.toThrow()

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
      items: [{ description: 'سیب درجه یک', count: 0, grossWeightG: 500_000, tareWeightG: 0, netWeightG: 500_000, unitPrice: 40_000 }],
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
      items: [{ description: 'سیب', count: 0, grossWeightG: 0, tareWeightG: 0, netWeightG: 100_000, unitPrice: 60_000, commissionBps: 0, laborAmount: 0 }],
      partners: [],
      notes: '',
    })

    await expect(voidPurchase(ctx, purchase.id, 'اشتباه')).rejects.toThrow()
    await voidSale(ctx, sale.id, 'اصلاح وزن')
    await voidPurchase(ctx, purchase.id, 'اشتباه در ثبت خرید')

    const lotAfter = (await db.select().from(lotsTable).where(eq(lotsTable.id, lot.id)))[0]!
    expect(lotAfter.status).toBe('closed')
    expect(lotAfter.remainingWeightG).toBe(0)
    expect(lotAfter.remainingCost).toBe(0)
    const trial = await getTrialBalance(ctx.orgId)
    expect(trial.balanced).toBe(true)
  })
})
