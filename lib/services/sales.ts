import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import {
  accounts,
  journalEntries,
  journalLines,
  organizations,
  parties,
  saleExpenses,
  saleItems,
  salePartners,
  sales,
  storageLots,
  type JournalEntry,
  type Sale,
  type SaleExpense,
  type SaleItem,
  type SalePartner,
  type StorageLot,
} from '@/lib/db/schema'
import { hasPermission, type SessionContext, assertPermission } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import type { OrgSettings } from '@/lib/domain'
import { ValidationError, NotFoundError, ConflictError } from '@/lib/errors'
import {
  cancelCheques,
  expenseChequeIds,
  getOrgSettings,
  hashToken,
  insertCheque,
  parseInput,
  requireMoneyAccount,
  requireOwnedProducts,
  requireParty,
} from '@/lib/services/common'
import {
  accountTotals,
  loadChart,
  nextDocumentNumber,
  postJournalEntry,
  reverseDocument,
} from '@/lib/accounting/ledger'
import {
  commissionSalePosting,
  computeCommissionTotals,
  computeTradeTotals,
  supplierNetPayable,
  tradeSalePosting,
} from '@/lib/accounting/postings'
import { CalcError, computePartnerShares, computeSaleLines } from '@/lib/accounting/sale-calc'
import { TOKEN_RE, createSaleSchema, type CreateSaleInput, type SaleItemInput } from '@/lib/validation/schemas'
import { pageBounds, pageResult, type PageInput, type PageResult } from '@/lib/pagination'

function calc<T>(fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (e instanceof CalcError) throw new ValidationError(e.message)
    throw e
  }
}

function toRawItems(items: SaleItemInput[]) {
  return items.map((i) => ({
    productId: i.productId ?? null,
    description: i.description,
    count: i.count,
    grossWeightG: i.grossWeightG,
    tareWeightG: i.tareWeightG,
    netWeightG: i.netWeightG,
    unitPrice: i.unitPrice,
    commissionBps: i.commissionBps,
    laborAmount: i.laborAmount,
  }))
}

/**
 * ثبت سند فروش (حق‌العمل / خرید و فروش / سردخانه) — کل عملیات در یک تراکنش:
 * اعتبارسنجی → محاسبه → سند دفتر کل → ردیف‌ها → مخارج و چک‌ها → شرکا → رویدادنگار.
 * فروش نقدی: رسید نقد مشتری در همان سند دفتر کل ثبت می‌شود (صندوق پیش‌فرض).
 * بهای تمام‌شدهٔ دستی فقط با مجوز costs.manage پذیرفته می‌شود.
 */
export async function createSale(ctx: SessionContext, rawInput: unknown): Promise<{ id: string; number: number }> {
  assertPermission(ctx, 'sales.create')
  const input = parseInput(createSaleSchema, rawInput) as CreateSaleInput

  return db.transaction(async (tx) => {
    const settings = await getOrgSettings(tx, ctx.orgId)
    const chart = await loadChart(tx, ctx.orgId)
    const customer = await requireParty(tx, ctx.orgId, input.customerId, ['customer'])
    await requireOwnedProducts(
      tx,
      ctx.orgId,
      input.items.map((i) => i.productId),
    )

    let computed: ReturnType<typeof computeSaleLines>
    let commissionTotal = 0
    let laborTotal = 0
    let expenseTotal = 0
    let rounding = 0
    let netTotal = 0
    let cogs = 0
    let profitBase = 0
    let supplierId: string | null = null
    let lot: StorageLot | null = null

    if (input.kind === 'commission') {
      const supplier = await requireParty(tx, ctx.orgId, input.supplierId, ['supplier'])
      supplierId = supplier.id
      computed = calc(() => computeSaleLines('commission', input.mode, toRawItems(input.items)))
      commissionTotal = computed.commissionTotal
      laborTotal = computed.laborTotal
      expenseTotal = input.expenses.reduce((s, e) => s + e.amount, 0)
      const totals = computeCommissionTotals({
        subtotal: computed.subtotal,
        commissionTotal,
        laborTotal,
        expenseTotal,
        roundingMode: settings.rounding,
      })
      rounding = totals.rounding
      netTotal = totals.netTotal
      if (supplierNetPayable({ subtotal: computed.subtotal, commissionTotal, laborTotal, expenseTotal }) < 0) {
        throw new ValidationError('جمع کارمزد، کارگری و مخارج از مبلغ فروش بیشتر است.')
      }
      profitBase = commissionTotal + laborTotal
    } else if (input.kind === 'trade') {
      computed = calc(() => computeSaleLines('trade', input.mode, toRawItems(input.items)))
      const totals = computeTradeTotals({ subtotal: computed.subtotal, roundingMode: settings.rounding })
      rounding = totals.rounding
      netTotal = totals.netTotal
      // بهای تمام‌شدهٔ دستی فقط با مجوز؛ بدون مجوز نادیده گرفته می‌شود تا سود قابل دستکاری نباشد
      cogs = hasPermission(ctx, 'costs.manage') ? input.costTotal : 0
      if (cogs > computed.subtotal) throw new ValidationError('بهای تمام‌شده نمی‌تواند از مبلغ فروش بیشتر باشد.')
      if (cogs > 0) {
        // بهای تمام‌شده نباید موجودی کالای انبار را منفی کند
        const inv = await accountTotals(tx, ctx.orgId, chart.byKey.inventory, { to: input.date })
        const available = Math.max(0, inv.debit - inv.credit)
        if (cogs > available) {
          throw new ValidationError(
            'بهای تمام‌شده از موجودی کالای انبار در این تاریخ بیشتر است؛ ابتدا خرید کالا را ثبت کنید.',
          )
        }
      }
      profitBase = computed.subtotal - cogs
    } else {
      // فروش از سردخانه: بار باید باز باشد و وزن خالص ردیف‌ها موجود باشد
      const lotRows = await tx
        .select()
        .from(storageLots)
        .where(and(eq(storageLots.orgId, ctx.orgId), eq(storageLots.id, input.lotId)))
        .for('update')
      lot = lotRows[0] ?? null
      if (!lot) throw new NotFoundError('بار سردخانه پیدا نشد.')
      if (lot.status !== 'open') throw new ConflictError('این بار سردخانه بسته شده است.')
      computed = calc(() => computeSaleLines('storage', input.mode, toRawItems(input.items)))
      if (computed.totalNetWeightG <= 0) {
        throw new ValidationError('در فروش از سردخانه، وزن خالص ردیف‌ها الزامی است.')
      }
      if (computed.totalNetWeightG > lot.remainingWeightG) {
        throw new ValidationError('وزن فروش از وزن باقیماندهٔ بار سردخانه بیشتر است.')
      }
      const totals = computeTradeTotals({ subtotal: computed.subtotal, roundingMode: settings.rounding })
      rounding = totals.rounding
      netTotal = totals.netTotal
      // بهای تمام‌شده: اگر کل باقیمانده فروخته شود، تمام بهای باقیمانده؛ وگرنه میانگین × وزن
      cogs =
        computed.totalNetWeightG === lot.remainingWeightG
          ? lot.remainingCost
          : Math.min(lot.remainingCost, Math.round((lot.avgCostPerKg * computed.totalNetWeightG) / 1000))
      profitBase = computed.subtotal - cogs
    }

    // شرکای موقت سند
    const partners = calc(() => computePartnerShares(profitBase, input.partners))
    for (const p of partners) {
      await requireParty(tx, ctx.orgId, p.partnerId, ['partner'])
    }

    // اعتبارسنجی حساب‌های مخارج و ساخت چک‌های دسته‌چک
    const saleId = crypto.randomUUID()
    const number = await nextDocumentNumber(tx, ctx.orgId, 'sale')

    const expenseRows: (typeof saleExpenses.$inferInsert)[] = []
    if (input.kind === 'commission') {
      for (const e of input.expenses) {
        let accountId: string | null = e.accountId ?? null
        if (e.paymentMethod === 'cash') {
          accountId = chart.money.find((m) => m.subtype === 'cash')?.id ?? null
          if (!accountId) throw new ValidationError('حساب صندوق تعریف نشده است.')
        } else if (e.paymentMethod === 'bank') {
          if (!accountId) throw new ValidationError('حساب بانکی را انتخاب کنید.')
          await requireMoneyAccount(tx, ctx.orgId, accountId, 'bank')
        } else {
          accountId = null
        }

        let chequeId: string | null = null
        if (e.paymentMethod === 'cheque' && e.cheque) {
          chequeId = await insertCheque(tx, {
            orgId: ctx.orgId,
            userId: ctx.userId,
            direction: 'issued',
            partyId: supplierId!,
            settlementId: null,
            cheque: e.cheque,
            amount: e.amount,
            accountId: chart.money.find((m) => m.subtype === 'bank')?.id ?? null,
            description: `کرایه/مخارج سند فروش شماره ${number}`,
          })
        }
        expenseRows.push({
          orgId: ctx.orgId,
          saleId,
          title: e.title,
          amount: e.amount,
          expenseDate: e.expenseDate,
          paymentMethod: e.paymentMethod,
          accountId,
          chequeId,
        })
      }
    }

    // فروش نقدی: رسید نقد به صندوق پیش‌فرض
    const cashAccountId = input.saleType === 'cash' ? (chart.money.find((m) => m.subtype === 'cash')?.id ?? null) : null
    const lines =
      input.kind === 'commission'
        ? commissionSalePosting({
            date: input.date,
            number,
            customerId: customer.id,
            supplierId: supplierId!,
            saleType: input.saleType,
            subtotal: computed.subtotal,
            commissionTotal,
            laborTotal,
            expenseTotal,
            rounding,
            netTotal,
            expenses: input.expenses.map((e, i) => ({
              title: e.title,
              amount: e.amount,
              paymentMethod: e.paymentMethod,
              accountId: expenseRows[i]?.accountId ?? null,
            })),
            partners: partners.map((p) => ({ partnerId: p.partnerId, shareAmount: p.shareAmount })),
            cashAccountId,
          })
        : tradeSalePosting({
            date: input.date,
            number,
            customerId: customer.id,
            subtotal: computed.subtotal,
            rounding,
            netTotal,
            cogs,
            fromStorage: input.kind === 'storage',
            partners: partners.map((p) => ({ partnerId: p.partnerId, shareAmount: p.shareAmount })),
            cashAccountId,
          })

    const label =
      input.kind === 'commission'
        ? `فروش حق‌العمل شماره ${number}`
        : input.kind === 'storage'
          ? `فروش از سردخانه شماره ${number}`
          : `فروش شماره ${number}`

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: input.kind === 'storage' ? 'storage_sale' : 'sale',
      date: input.date,
      description: `${label} — ${customer.name}`,
      refType: 'sale',
      refId: saleId,
      lines,
    })

    await tx.insert(sales).values({
      id: saleId,
      orgId: ctx.orgId,
      number,
      kind: input.kind,
      customerId: customer.id,
      supplierId,
      lotId: input.kind === 'storage' ? input.lotId : null,
      date: input.date,
      saleType: input.saleType,
      mode: input.mode,
      subtotal: computed.subtotal,
      commissionTotal,
      laborTotal,
      expenseTotal,
      rounding,
      netTotal,
      costTotal: cogs,
      notes: input.notes || null,
      // لینک عمومی تا زمانی که صاحب مجوز نسازد وجود ندارد
      shareToken: null,
      journalEntryId,
      createdBy: ctx.userId,
    })

    if (computed.items.length > 0) {
      await tx.insert(saleItems).values(
        computed.items.map((item, index) => ({
          orgId: ctx.orgId,
          saleId,
          productId: item.productId,
          description: item.description,
          count: item.count,
          grossWeightG: item.grossWeightG,
          tareWeightG: item.tareWeightG,
          netWeightG: item.netWeightG,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
          commissionBps: item.commissionBps,
          commissionAmount: item.commissionAmount,
          laborAmount: item.laborAmount,
          sortOrder: index,
        })),
      )
    }
    if (expenseRows.length > 0) await tx.insert(saleExpenses).values(expenseRows)
    if (partners.length > 0) {
      await tx.insert(salePartners).values(
        partners.map((p) => ({
          orgId: ctx.orgId,
          saleId,
          partnerId: p.partnerId,
          shareBps: p.shareBps,
          shareAmount: p.shareAmount,
        })),
      )
    }

    if (lot) {
      const remainingWeightG = lot.remainingWeightG - computed.totalNetWeightG
      await tx
        .update(storageLots)
        .set({
          remainingWeightG,
          remainingCost: lot.remainingCost - cogs,
          status: remainingWeightG === 0 ? 'closed' : 'open',
          updatedAt: new Date(),
        })
        .where(eq(storageLots.id, lot.id))
    }

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'sale.create',
      entityType: 'sale',
      entityId: saleId,
      summary: `${label} برای ${customer.name} — ${netTotal} ریال`,
      meta: { kind: input.kind, netTotal, items: computed.items.length, saleType: input.saleType },
    })

    return { id: saleId, number }
  })
}

/** دلیل ابطال را پاک/بررسی می‌کند */
function cleanReason(reason: unknown): string {
  if (typeof reason !== 'string') throw new ValidationError('دلیل ابطال را بنویسید.')
  const cleaned = reason.trim()
  if (cleaned.length < 3 || cleaned.length > 255) throw new ValidationError('دلیل ابطال را بنویسید (حداقل ۳ کاراکتر).')
  return cleaned
}

/** ابطال سند فروش: سند معکوس در دفتر + بازگرداندن موجودی سردخانه + ابطال چک‌های مخارج */
export async function voidSale(ctx: SessionContext, saleId: string, reason: unknown): Promise<void> {
  assertPermission(ctx, 'sales.void')
  const cleanReasonValue = cleanReason(reason)

  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(sales)
      .where(and(eq(sales.orgId, ctx.orgId), eq(sales.id, saleId)))
      .for('update')
    const sale = rows[0]
    if (!sale) throw new NotFoundError('سند فروش پیدا نشد.')
    if (sale.status === 'void') throw new ConflictError('این سند قبلاً ابطال شده است.')
    if (!sale.journalEntryId) throw new ConflictError('سند دفتر کل برای این فروش یافت نشد.')

    if (sale.kind === 'storage' && sale.lotId) {
      const lotRows = await tx.select().from(storageLots).where(eq(storageLots.id, sale.lotId)).for('update')
      const lot = lotRows[0]
      if (lot) {
        const itemRows = await tx
          .select({ w: sql<string>`coalesce(sum(${saleItems.netWeightG}), 0)` })
          .from(saleItems)
          .where(eq(saleItems.saleId, sale.id))
        const weight = Number(itemRows[0]?.w ?? 0)
        await tx
          .update(storageLots)
          .set({
            remainingWeightG: lot.remainingWeightG + weight,
            remainingCost: lot.remainingCost + sale.costTotal,
            status: 'open',
            updatedAt: new Date(),
          })
          .where(eq(storageLots.id, lot.id))
      }
    }

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: sale.journalEntryId,
      originalDate: sale.date,
      description: `ابطال سند فروش شماره ${sale.number} — ${cleanReasonValue}`,
    })

    // چک‌های خرج بار این سند باید هنوز در وضعیت اولیه باشند؛ وگرنه کل ابطال لغو می‌شود
    await cancelCheques(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      chequeIds: await expenseChequeIds(tx, 'sale', sale.id, ctx.orgId),
      journalEntryId: voidEntryId,
      note: `ابطال سند فروش شماره ${sale.number}`,
    })

    await tx.update(sales).set({ status: 'void', voidEntryId, updatedAt: new Date() }).where(eq(sales.id, sale.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'sale.void',
      entityType: 'sale',
      entityId: sale.id,
      summary: `ابطال فروش شماره ${sale.number} — ${cleanReasonValue}`,
    })
  })
}

/* ────────────────────────── خواندن ────────────────────────── */

export type SaleListRow = Sale & { customerName: string; supplierName: string | null }

export type SaleListResult = PageResult<SaleListRow> & {
  /** جمع مبلغ اسناد معتبرِ همهٔ نتایج فیلتر (نه فقط این صفحه) */
  postedTotal: number
}

export async function listSales(
  orgId: string,
  filters: { from?: string; to?: string; kind?: Sale['kind'] } & PageInput = {},
): Promise<SaleListResult> {
  const conditions = [eq(sales.orgId, orgId)]
  if (filters.from) conditions.push(gte(sales.date, filters.from))
  if (filters.to) conditions.push(lte(sales.date, filters.to))
  if (filters.kind) conditions.push(eq(sales.kind, filters.kind))
  const where = and(...conditions)
  const bounds = pageBounds(filters)

  const [rows, aggregates] = await Promise.all([
    db
      .select({ sale: sales, customerName: parties.name })
      .from(sales)
      .innerJoin(parties, eq(parties.id, sales.customerId))
      .where(where)
      .orderBy(desc(sales.date), desc(sales.number))
      .limit(bounds.limit)
      .offset(bounds.offset),
    db
      .select({
        total: sql<string>`count(*)`,
        postedTotal: sql<string>`coalesce(sum(case when ${sales.status} = 'posted' then ${sales.netTotal} else 0 end), 0)`,
      })
      .from(sales)
      .where(where),
  ])

  const supplierIds = Array.from(new Set(rows.map((r) => r.sale.supplierId).filter((v): v is string => Boolean(v))))
  const supplierNames = new Map<string, string>()
  if (supplierIds.length > 0) {
    const suppliers = await db
      .select({ id: parties.id, name: parties.name })
      .from(parties)
      .where(and(eq(parties.orgId, orgId), inArray(parties.id, supplierIds)))
    for (const s of suppliers) supplierNames.set(s.id, s.name)
  }

  const page = pageResult(
    rows.map((r) => ({
      ...r.sale,
      customerName: r.customerName,
      supplierName: r.sale.supplierId ? (supplierNames.get(r.sale.supplierId) ?? null) : null,
    })),
    Number(aggregates[0]?.total ?? 0),
    bounds,
  )
  return { ...page, postedTotal: Number(aggregates[0]?.postedTotal ?? 0) }
}

export type SaleDetail = {
  sale: Sale
  customerName: string
  customerPhone: string | null
  customerAddress: string | null
  supplierName: string | null
  supplierPhone: string | null
  supplierAddress: string | null
  lotTitle: string | null
  items: SaleItem[]
  expenses: SaleExpense[]
  partners: (SalePartner & { partnerName: string })[]
}

export async function getSaleDetail(orgId: string, saleId: string): Promise<SaleDetail | null> {
  const rows = await db
    .select({
      sale: sales,
      customerName: parties.name,
      customerPhone: parties.phone,
      customerAddress: parties.address,
    })
    .from(sales)
    .innerJoin(parties, eq(parties.id, sales.customerId))
    .where(and(eq(sales.orgId, orgId), eq(sales.id, saleId)))
    .limit(1)
  const row = rows[0]
  if (!row) return null

  const [items, expenses, partners, supplier, lot] = await Promise.all([
    db.select().from(saleItems).where(eq(saleItems.saleId, saleId)).orderBy(saleItems.sortOrder),
    db.select().from(saleExpenses).where(eq(saleExpenses.saleId, saleId)),
    db
      .select({ partner: salePartners, partnerName: parties.name })
      .from(salePartners)
      .innerJoin(parties, eq(parties.id, salePartners.partnerId))
      .where(eq(salePartners.saleId, saleId)),
    row.sale.supplierId
      ? db
          .select({ name: parties.name, phone: parties.phone, address: parties.address })
          .from(parties)
          .where(and(eq(parties.orgId, orgId), eq(parties.id, row.sale.supplierId)))
          .limit(1)
      : Promise.resolve([]),
    row.sale.lotId
      ? db.select({ title: storageLots.title }).from(storageLots).where(eq(storageLots.id, row.sale.lotId)).limit(1)
      : Promise.resolve([]),
  ])

  return {
    sale: row.sale,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerAddress: row.customerAddress,
    supplierName: supplier[0]?.name ?? null,
    supplierPhone: supplier[0]?.phone ?? null,
    supplierAddress: supplier[0]?.address ?? null,
    lotTitle: lot[0]?.title ?? null,
    items,
    expenses,
    partners: partners.map((p) => ({ ...p.partner, partnerName: p.partnerName })),
  }
}

export type SaleJournal = {
  entry: JournalEntry
  lines: { debit: number; credit: number; memo: string | null; code: string; name: string }[]
}

/** سند دفتر کل متناظر با فروش (شفافیت حسابداری) — فقط اگر به همین مجموعه تعلق داشته باشد */
export async function getSaleJournal(orgId: string, journalEntryId: string): Promise<SaleJournal | null> {
  const entryRows = await db
    .select({ entry: journalEntries })
    .from(journalEntries)
    .where(and(eq(journalEntries.orgId, orgId), eq(journalEntries.id, journalEntryId)))
    .limit(1)
  const entry = entryRows[0]?.entry
  if (!entry) return null
  const lines = await db
    .select({
      debit: journalLines.debit,
      credit: journalLines.credit,
      memo: journalLines.memo,
      code: accounts.code,
      name: accounts.name,
    })
    .from(journalLines)
    .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
    .where(eq(journalLines.entryId, entry.id))
    .orderBy(asc(journalLines.id))
  return { entry, lines }
}

/**
 * ساخت (یا جایگزینی) لینک اشتراک عمومی صافی. توکن خام فقط یک بار به کاربر برمی‌گردد
 * و در دیتابیس هش SHA-256 آن ذخیره می‌شود؛ با ساخت لینک جدید، لینک قبلی باطل می‌شود.
 */
export async function regenerateShareToken(ctx: SessionContext, saleId: string): Promise<string> {
  assertPermission(ctx, 'sales.share')
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: sales.id, status: sales.status, number: sales.number })
      .from(sales)
      .where(and(eq(sales.orgId, ctx.orgId), eq(sales.id, saleId)))
      .for('update')
    const sale = rows[0]
    if (!sale) throw new NotFoundError('سند فروش پیدا نشد.')
    if (sale.status !== 'posted') throw new ConflictError('فقط سند معتبر لینک اشتراک دارد.')

    const raw = randomBytes(24).toString('base64url')
    await tx
      .update(sales)
      .set({ shareToken: hashToken(raw) })
      .where(eq(sales.id, saleId))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'sale.share',
      entityType: 'sale',
      entityId: saleId,
      summary: `ساخت لینک اشتراک صافی شماره ${sale.number}`,
    })
    return raw
  })
}

/** لغو لینک اشتراک عمومی (صفحهٔ عمومی از آن پس ۴۰۴ می‌دهد) */
export async function revokeShareToken(ctx: SessionContext, saleId: string): Promise<void> {
  assertPermission(ctx, 'sales.share')
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ number: sales.number, shareToken: sales.shareToken })
      .from(sales)
      .where(and(eq(sales.orgId, ctx.orgId), eq(sales.id, saleId)))
      .for('update')
    const sale = rows[0]
    if (!sale) throw new NotFoundError('سند فروش پیدا نشد.')
    if (!sale.shareToken) return
    await tx.update(sales).set({ shareToken: null }).where(eq(sales.id, saleId))
    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'sale.share.revoke',
      entityType: 'sale',
      entityId: saleId,
      summary: `لغو لینک اشتراک صافی شماره ${sale.number}`,
    })
  })
}

/** دادهٔ عمومی صافی: فقط فیلدهایی که مشتری باید ببیند — بدون کارمزد، مخارج، یادداشت و بهای تمام‌شده */
export type PublicSale = {
  sale: Pick<
    Sale,
    'id' | 'number' | 'date' | 'kind' | 'saleType' | 'mode' | 'subtotal' | 'rounding' | 'netTotal' | 'status'
  >
  customerName: string
  customerPhone: string | null
  customerAddress: string | null
  items: Pick<
    SaleItem,
    'id' | 'description' | 'count' | 'grossWeightG' | 'tareWeightG' | 'netWeightG' | 'unitPrice' | 'lineTotal'
  >[]
  orgName: string
  orgPhone: string | null
  orgAddress: string | null
  /** پانویس چاپ از تنظیمات مجموعه */
  footer: string
}

/** خواندن عمومی صافی با توکن اشتراک (بدون احراز هویت) — توکن خام هرگز در دیتابیس ذخیره نمی‌شود */
export async function getSharedSale(token: string): Promise<PublicSale | null> {
  if (!TOKEN_RE.test(token)) return null
  const hash = hashToken(token)
  const rows = await db
    .select({
      orgId: sales.orgId,
      sale: {
        id: sales.id,
        number: sales.number,
        date: sales.date,
        kind: sales.kind,
        saleType: sales.saleType,
        mode: sales.mode,
        subtotal: sales.subtotal,
        rounding: sales.rounding,
        netTotal: sales.netTotal,
        status: sales.status,
      },
      customerName: parties.name,
      customerPhone: parties.phone,
      customerAddress: parties.address,
    })
    .from(sales)
    .innerJoin(parties, eq(parties.id, sales.customerId))
    .where(and(eq(sales.shareToken, hash), eq(sales.status, 'posted')))
    .limit(1)
  const row = rows[0]
  if (!row) return null

  const [orgRows, items] = await Promise.all([
    db
      .select({
        name: organizations.name,
        phone: organizations.phone,
        address: organizations.address,
        settings: organizations.settings,
      })
      .from(organizations)
      .where(eq(organizations.id, row.orgId))
      .limit(1),
    db
      .select({
        id: saleItems.id,
        description: saleItems.description,
        count: saleItems.count,
        grossWeightG: saleItems.grossWeightG,
        tareWeightG: saleItems.tareWeightG,
        netWeightG: saleItems.netWeightG,
        unitPrice: saleItems.unitPrice,
        lineTotal: saleItems.lineTotal,
      })
      .from(saleItems)
      .where(eq(saleItems.saleId, row.sale.id))
      .orderBy(saleItems.sortOrder),
  ])
  const org = orgRows[0]

  return {
    sale: row.sale,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerAddress: row.customerAddress,
    items,
    orgName: org?.name ?? '',
    orgPhone: org?.phone ?? null,
    orgAddress: org?.address ?? null,
    footer: (org?.settings as OrgSettings | null)?.printFooter ?? '',
  }
}
