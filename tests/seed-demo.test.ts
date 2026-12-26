/**
 * دادهٔ نمونهٔ نمایشی برای اجرای محلی.
 * اجرا: RUN_SEED=1 DATABASE_URL=mysql://root@127.0.0.1:3307/tazmin npx vitest run tests/seed-demo.test.ts
 *
 * کاربر نمایشی: demo@tazmin.ir / Demo@12345
 */
import { afterAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { hashPassword } from 'better-auth/crypto'
import { db, pool } from '@/lib/db'
import {
  account,
  cheques as chequesTable,
  loanInstallments as installmentsTable,
  storageLots as lotsTable,
  user,
} from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { rolePermissions, type Permission, type Role } from '@/lib/domain'
import { addDaysISO, addMonthsISO, todayISO } from '@/lib/dates'
import { provisionOrganization, updateOrgSettings } from '@/lib/services/org'
import { createParty, createProduct } from '@/lib/services/parties'
import { createSale } from '@/lib/services/sales'
import { createPurchase } from '@/lib/services/purchases'
import {
  changeChequeStatus,
  createCashEntry,
  createLoan,
  createSettlement,
  createTransfer,
  payLoanInstallment,
} from '@/lib/services/finance'
import { getAccountBalances, getTrialBalance } from '@/lib/services/reports'
import { loadChart } from '@/lib/accounting/ledger'

const run = process.env.RUN_SEED === '1' && Boolean(process.env.DATABASE_URL)

const DEMO_EMAIL = 'demo@tazmin.ir'
const DEMO_PASSWORD = 'Demo@12345'

describe.skipIf(!run)('demo seed', () => {
  afterAll(async () => {
    await pool.end()
  })

  it('creates the demo account and a realistic dataset', async () => {
    const existing = await db.select().from(user).where(eq(user.email, DEMO_EMAIL)).limit(1)
    if (existing[0]) {
      console.log('دادهٔ نمونه از قبل وجود دارد؛ چیزی تغییر نکرد.')
      return
    }

    /* ── کاربر و مجموعه ── */
    const userId = randomUUID()
    await db.insert(user).values({
      id: userId,
      name: 'مدیر نمونه',
      email: DEMO_EMAIL,
      emailVerified: true,
    })
    await db.insert(account).values({
      id: randomUUID(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: await hashPassword(DEMO_PASSWORD),
    })

    const orgName = 'بنگاه میوه و تره‌بار تضمین'
    const { orgId } = await db.transaction(async (tx) => provisionOrganization(tx, { userId, orgName }))

    const ownerMembershipId = randomUUID()
    const ctx: SessionContext = {
      userId,
      userName: 'مدیر نمونه',
      userEmail: DEMO_EMAIL,
      orgId,
      orgName,
      role: 'owner' as Role,
      permissions: rolePermissions.owner as readonly Permission[],
      membershipId: ownerMembershipId,
      orgs: [{ orgId, orgName, role: 'owner' as Role, membershipId: ownerMembershipId }],
    }

    await updateOrgSettings(ctx, {
      name: orgName,
      phone: '021-55001122',
      address: 'تهران، بازار میوه و تره‌بار، غرفهٔ ۱۲',
      rounding: 'nearest_1000',
      printFooter: 'با تشکر از اعتماد شما — نرم‌افزار تضمین',
    })

    const today = todayISO()
    const d = (days: number) => addDaysISO(today, days)

    /* ── طرف‌حساب‌ها ── */
    const customerGreen = (
      await createParty(ctx, {
        kind: 'customer',
        name: 'فروشگاه زنجیره‌ای سبز',
        phone: '09121110001',
        address: 'تهران، خیابان ولیعصر',
        openingBalance: 0,
      })
    ).id
    const customerBazaar = (
      await createParty(ctx, {
        kind: 'customer',
        name: 'میوه‌فروشی میدان',
        phone: '09121110002',
        openingBalance: 12_000_000,
        note: 'ماندهٔ اولیه از دفتر قبلی',
      })
    ).id
    const customerRestaurant = (
      await createParty(ctx, { kind: 'customer', name: 'رستوران باغ ایرانی', phone: '09121110003', openingBalance: 0 })
    ).id
    const supplierRezaei = (
      await createParty(ctx, {
        kind: 'supplier',
        name: 'بارفرست حاج رضایی',
        phone: '09122220001',
        openingBalance: -8_000_000,
        note: 'بستانکار از سال قبل',
      })
    ).id
    const supplierGhasemi = (
      await createParty(ctx, { kind: 'supplier', name: 'بارفرست قاسمی', phone: '09122220002', openingBalance: 0 })
    ).id
    const partnerMohammadi = (
      await createParty(ctx, { kind: 'partner', name: 'شریک — آقای محمدی', phone: '09123330001', openingBalance: 0 })
    ).id
    const partnerKarimi = (
      await createParty(ctx, { kind: 'partner', name: 'شریک — خانم کریمی', phone: '09123330002', openingBalance: 0 })
    ).id
    const workerHasan = (
      await createParty(ctx, { kind: 'employee', name: 'کارگر — حسن', phone: '09124440001', openingBalance: 0 })
    ).id

    /* ── کالاها ── */
    await createProduct(ctx, { name: 'سیب گلاب', unit: 'kg', defaultCommissionBps: 500, defaultLaborPerKg: 2000 })
    await createProduct(ctx, { name: 'پرتقال تامسون', unit: 'kg', defaultCommissionBps: 500, defaultLaborPerKg: 2500 })
    await createProduct(ctx, { name: 'موز', unit: 'kg', defaultCommissionBps: 500, defaultLaborPerKg: 1500 })
    await createProduct(ctx, { name: 'خیار گلخانه‌ای', unit: 'kg', defaultCommissionBps: 400, defaultLaborPerKg: 1800 })
    await createProduct(ctx, { name: 'هندوانه', unit: 'kg', defaultCommissionBps: 300, defaultLaborPerKg: 1000 })

    /* ── فروش حق‌العمل ۱ (اعتباری) ── */
    await createSale(ctx, {
      kind: 'commission',
      customerId: customerGreen,
      supplierId: supplierRezaei,
      date: d(-10),
      saleType: 'credit',
      mode: 'net_weight',
      items: [
        {
          description: 'سیب گلاب درجه یک',
          count: 0,
          grossWeightG: 2_050_000,
          tareWeightG: 50_000,
          netWeightG: 2_000_000,
          unitPrice: 120_000,
          commissionBps: 500,
          laborAmount: 4_000_000,
        },
        {
          description: 'پرتقال تامسون شمال',
          count: 0,
          grossWeightG: 1_550_000,
          tareWeightG: 50_000,
          netWeightG: 1_500_000,
          unitPrice: 95_000,
          commissionBps: 500,
          laborAmount: 3_000_000,
        },
      ],
      expenses: [
        {
          title: 'کرایهٔ حمل تا میدان',
          amount: 2_500_000,
          expenseDate: d(-10),
          paymentMethod: 'cash',
          accountId: null,
          cheque: null,
        },
      ],
      partners: [{ partnerId: partnerMohammadi, shareBps: 2000 }],
      notes: 'بار سالم تحویل شد.',
    })

    /* ── فروش حق‌العمل ۲ (نقدی، تعدادی-وزنی) ── */
    await createSale(ctx, {
      kind: 'commission',
      customerId: customerBazaar,
      supplierId: supplierGhasemi,
      date: d(-6),
      saleType: 'cash',
      mode: 'count_net_weight',
      items: [
        {
          description: 'موز درجه یک (۱۲۰ کارتن)',
          count: 120,
          grossWeightG: 1_560_000,
          tareWeightG: 120_000,
          netWeightG: 1_440_000,
          unitPrice: 110_000,
          commissionBps: 500,
          laborAmount: 2_000_000,
        },
      ],
      expenses: [
        {
          title: 'کارگری تخلیه',
          amount: 1_500_000,
          expenseDate: d(-6),
          paymentMethod: 'cash',
          accountId: null,
          cheque: null,
        },
      ],
      partners: [{ partnerId: partnerKarimi, shareBps: 1500 }],
      notes: '',
    })

    /* ── خرید سردخانه‌ای (تشکیل بار) ── */
    const storagePurchase = await createPurchase(ctx, {
      kind: 'storage',
      supplierId: supplierRezaei,
      date: d(-8),
      lotTitle: 'ماشین ۱۲ — پرتقال تامسون',
      productName: 'پرتقال تامسون',
      items: [
        {
          description: 'پرتقال تامسون (۲۰۰۰ کیلوگرم)',
          count: 0,
          grossWeightG: 2_040_000,
          tareWeightG: 40_000,
          netWeightG: 2_000_000,
          unitPrice: 55_000,
        },
      ],
      expenses: [
        {
          title: 'کرایهٔ حمل به سردخانه',
          amount: 6_000_000,
          expenseDate: d(-8),
          paymentMethod: 'cash',
          accountId: null,
          cheque: null,
        },
        {
          title: 'کارگری و تخلیه در سردخانه',
          amount: 3_000_000,
          expenseDate: d(-8),
          paymentMethod: 'cash',
          accountId: null,
          cheque: null,
        },
      ],
      partners: [],
      notes: 'بار با میانگین بهای هر کیلو ۵۹٬۵۰۰ ریال.',
    })
    const lot = (await db.select().from(lotsTable).where(eq(lotsTable.purchaseId, storagePurchase.id)))[0]!
    expect(lot.avgCostPerKg).toBe(59_500)

    /* ── فروش از سردخانه (با بهای تمام‌شدهٔ واقعی) ── */
    await createSale(ctx, {
      kind: 'storage',
      customerId: customerRestaurant,
      lotId: lot.id,
      date: d(-4),
      saleType: 'cash',
      mode: 'net_weight',
      items: [
        {
          description: 'پرتقال تامسون از سردخانه',
          count: 0,
          grossWeightG: 0,
          tareWeightG: 0,
          netWeightG: 600_000,
          unitPrice: 92_000,
          commissionBps: 0,
          laborAmount: 0,
        },
      ],
      partners: [{ partnerId: partnerMohammadi, shareBps: 1000 }],
      notes: '۶۰۰ کیلوگرم تحویل رستوران.',
    })

    /* ── خرید آزاد (غیر سردخانه‌ای) ── */
    // ۱٬۰۰۰ کیلوگرم خیار گلخانه‌ای × ۹۵٬۰۰۰ ریال = ۹۵٬۰۰۰٬۰۰۰ ریال موجودی کالا
    // (کرایهٔ حمل در خرید آزاد مستقیماً هزینهٔ حمل می‌شود و به بهای موجودی اضافه نمی‌شود)
    await createPurchase(ctx, {
      kind: 'trade',
      supplierId: supplierGhasemi,
      date: d(-12),
      items: [
        {
          description: 'خیار گلخانه‌ای (۱۰۰۰ کیلوگرم)',
          count: 0,
          grossWeightG: 1_040_000,
          tareWeightG: 40_000,
          netWeightG: 1_000_000,
          unitPrice: 95_000,
        },
      ],
      expenses: [
        {
          title: 'کرایهٔ حمل',
          amount: 1_800_000,
          expenseDate: d(-12),
          paymentMethod: 'cash',
          accountId: null,
          cheque: null,
        },
      ],
      partners: [],
      notes: '',
    })

    /* ── فروش آزاد ── */
    // ۸۰۰ کیلوگرم از همان خیار × ۱۸۰٬۰۰۰ ریال = ۱۴۴٬۰۰۰٬۰۰۰ ریال؛
    // بهای تمام‌شده = ۸۰۰ × ۹۵٬۰۰۰ = ۷۶٬۰۰۰٬۰۰۰ ریال (۲۰۰ کیلو، ۱۹٬۰۰۰٬۰۰۰ ریال در انبار می‌ماند)
    await createSale(ctx, {
      kind: 'trade',
      customerId: customerGreen,
      date: d(-5),
      saleType: 'cash',
      mode: 'net_weight',
      items: [
        {
          description: 'خیار گلخانه‌ای',
          count: 0,
          grossWeightG: 0,
          tareWeightG: 0,
          netWeightG: 800_000,
          unitPrice: 180_000,
          commissionBps: 0,
          laborAmount: 0,
        },
      ],
      costTotal: 76_000_000,
      partners: [{ partnerId: partnerKarimi, shareBps: 1000 }],
      notes: '',
    })

    /* ── دریافت و پرداخت‌ها ── */
    const chart = await loadChart(db, orgId)
    const bankId = chart.money.find((m) => m.subtype === 'bank')!.id
    const cashId = chart.money.find((m) => m.subtype === 'cash')!.id

    // دریافت از فروشگاه سبز: نقد + چک + کارت‌به‌کارت
    await createSettlement(ctx, {
      kind: 'receipt',
      partyId: customerGreen,
      date: d(-2),
      cashAmount: 50_000_000,
      chequeAmount: 60_000_000,
      transferAmount: 40_000_000,
      accountId: bankId,
      cheque: { chequeNo: '458721', bankName: 'بانک ملت', bankAccount: '1234567890', dueDate: d(5) },
      description: 'تسویهٔ بخشی از صافی سیب و پرتقال',
    })
    // دریافت نقدی از میوه‌فروشی میدان
    await createSettlement(ctx, {
      kind: 'receipt',
      partyId: customerBazaar,
      date: d(-1),
      cashAmount: 30_000_000,
      chequeAmount: 0,
      transferAmount: 0,
      accountId: null,
      cheque: null,
      description: 'دریافت نقدی',
    })
    // پرداخت به بارفرست رضایی: نقد + چک صادره
    await createSettlement(ctx, {
      kind: 'payment',
      partyId: supplierRezaei,
      date: d(-2),
      cashAmount: 60_000_000,
      chequeAmount: 40_000_000,
      transferAmount: 0,
      accountId: null,
      cheque: { chequeNo: '778123', bankName: 'بانک ملی', bankAccount: '9876543210', dueDate: d(10) },
      description: 'پرداخت علی‌الحساب بار سیب',
    })
    // پرداخت به بارفرست قاسمی با کارت‌به‌کارت
    await createSettlement(ctx, {
      kind: 'payment',
      partyId: supplierGhasemi,
      date: d(-1),
      cashAmount: 0,
      chequeAmount: 0,
      transferAmount: 20_000_000,
      accountId: bankId,
      cheque: null,
      description: 'پرداخت بخشی از بدهی موز',
    })

    // چرخهٔ چک دریافتی: واگذاری به بانک → وصول
    const receivedCheque = (await db
      .select()
      .from(chequesTable)
      .where(eq(chequesTable.orgId, orgId))
      .then((rows) => rows.find((c) => c.direction === 'received' && c.chequeNo === '458721')))!
    await changeChequeStatus(ctx, receivedCheque.id, {
      toStatus: 'deposited',
      date: d(-1),
      accountId: bankId,
      note: 'واگذاری به بانک ملت',
    })
    await changeChequeStatus(ctx, receivedCheque.id, {
      toStatus: 'cleared',
      date: today,
      accountId: bankId,
      note: 'وصول شد',
    })

    // چرخهٔ چک صادره: پرداخت
    const issuedCheque = (await db
      .select()
      .from(chequesTable)
      .where(eq(chequesTable.orgId, orgId))
      .then((rows) => rows.find((c) => c.direction === 'issued' && c.chequeNo === '778123')))!
    await changeChequeStatus(ctx, issuedCheque.id, { toStatus: 'paid', date: today, accountId: bankId, note: 'نقد شد' })

    /* ── انتقال وجه و ورود نقدی متفرقه ── */
    await createTransfer(ctx, {
      date: d(-1),
      fromAccountId: bankId,
      toAccountId: cashId,
      amount: 15_000_000,
      description: 'تنخواه صندوق',
    })
    await createCashEntry(ctx, {
      kind: 'general_expense',
      title: 'اجارهٔ غرفه — ماه جاری',
      amount: 12_000_000,
      date: d(-5),
      accountId: cashId,
      partyId: null,
      description: '',
    })
    await createCashEntry(ctx, {
      kind: 'salary',
      title: 'حقوق کارگر — حسن',
      amount: 9_000_000,
      date: d(-2),
      accountId: cashId,
      partyId: workerHasan,
      description: '',
    })
    await createCashEntry(ctx, {
      kind: 'bank_profit',
      title: 'سود سپردهٔ بانک',
      amount: 1_250_000,
      date: d(-1),
      accountId: bankId,
      partyId: null,
      description: '',
    })
    await createCashEntry(ctx, {
      kind: 'other_income',
      title: 'فروش کارتن و پالت',
      amount: 800_000,
      date: d(-3),
      accountId: cashId,
      partyId: null,
      description: '',
    })

    /* ── تسهیلات و پرداخت قسط اول ── */
    const loan = await createLoan(ctx, {
      title: 'تسهیلات سرمایه در گردش',
      lender: 'بانک کشاورزی',
      principal: 200_000_000,
      installmentCount: 6,
      interestTotal: 36_000_000,
      accountId: bankId,
      date: d(-15),
      firstDueDate: addMonthsISO(today, -1),
      description: '',
    })
    const firstInstallment = (
      await db
        .select()
        .from(installmentsTable)
        .where(eq(installmentsTable.loanId, loan.id))
        .orderBy(asc(installmentsTable.seq))
    )[0]!
    await payLoanInstallment(ctx, firstInstallment.id, {
      date: d(-1),
      amount: firstInstallment.principalAmount + firstInstallment.interestAmount,
    })

    /* ── بررسی نهایی سلامت داده ── */
    const trial = await getTrialBalance(orgId)
    expect(trial.balanced).toBe(true)

    // موجودی انبار و سردخانه هرگز نباید منفی شود (بهای تمام‌شدهٔ دستی نباید از موجودی بیشتر باشد)
    const balances = await getAccountBalances(orgId)
    const inventory = balances.find((b) => b.account.code === '1105')
    const storageInventory = balances.find((b) => b.account.code === '1106')
    expect(inventory?.balance).toBe(19_000_000)
    expect(storageInventory?.balance).toBe(83_300_000)

    console.log(`دادهٔ نمونه ساخته شد — ورود با ${DEMO_EMAIL} / ${DEMO_PASSWORD}`)
  })
})
