import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import {
  organizations,
  parties,
  saleExpenses,
  saleItems,
  salePartners,
  sales,
  storageLots,
  type Sale,
  type SaleExpense,
  type SaleItem,
  type SalePartner,
  type StorageLot,
} from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import { ValidationError, NotFoundError, ConflictError } from '@/lib/errors'
import { getOrgSettings, insertCheque, parseInput, requireMoneyAccount, requireParty } from '@/lib/services/common'
import { loadChart, nextDocumentNumber, postJournalEntry, reverseJournalEntry } from '@/lib/accounting/ledger'
import {
  commissionSalePosting,
  computeCommissionTotals,
  computeTradeTotals,
  supplierNetPayable,
  tradeSalePosting,
} from '@/lib/accounting/postings'
import { CalcError, computePartnerShares, computeSaleLines } from '@/lib/accounting/sale-calc'
import { createSaleSchema, type CreateSaleInput, type SaleItemInput } from '@/lib/validation/schemas'

function calc<T>(fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (e instanceof CalcError) throw new ValidationError(e.message)
    throw e
  }
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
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
 */
export async function createSale(ctx: SessionContext, rawInput: unknown): Promise<{ id: string; number: number }> {
  const input = parseInput(createSaleSchema, rawInput) as CreateSaleInput

  return db.transaction(async (tx) => {
    const settings = await getOrgSettings(tx, ctx.orgId)
    const chart = await loadChart(tx, ctx.orgId)
    const customer = await requireParty(tx, ctx.orgId, input.customerId, ['customer'])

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
      cogs = input.costTotal
      if (cogs > computed.subtotal) throw new ValidationError('بهای تمام‌شده نمی‌تواند از مبلغ فروش بیشتر باشد.')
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

    const rawShareToken = randomBytes(24).toString('base64url')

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
      shareToken: hashToken(rawShareToken),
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
      meta: { kind: input.kind, netTotal, items: computed.items.length },
    })

    return { id: saleId, number }
  })
}

/** ابطال سند فروش: سند معکوس در دفتر + بازگرداندن موجودی سردخانه */
export async function voidSale(ctx: SessionContext, saleId: string, reason: string): Promise<void> {
  const cleanReason = reason.trim()
  if (cleanReason.length < 3) throw new ValidationError('دلیل ابطال را بنویسید.')

  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(sales)
      .where(and(eq(sales.orgId, ctx.orgId), eq(sales.id, saleId)))
      .for('update')
    const sale = rows[0]
    if (!sale) throw new NotFoundError('سند فروش پیدا نشد.')
    if (sale.status === 'void') throw new ConflictError('این سند قبلاً ابطال شده است.')
    if (sale.locked) throw new ConflictError('سند قفل است و قابل ابطال نیست.')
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

    const voidEntryId = await reverseJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: sale.journalEntryId,
      date: new Date().toISOString().slice(0, 10),
      description: `ابطال سند فروش شماره ${sale.number} — ${cleanReason}`,
    })

    await tx
      .update(sales)
      .set({ status: 'void', voidEntryId, updatedAt: new Date() })
      .where(eq(sales.id, sale.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'sale.void',
      entityType: 'sale',
      entityId: sale.id,
      summary: `ابطال فروش شماره ${sale.number} — ${cleanReason}`,
    })
  })
}

/* ────────────────────────── خواندن ────────────────────────── */

export type SaleListRow = Sale & { customerName: string; supplierName: string | null }

export async function listSales(
  orgId: string,
  filters: { from?: string; to?: string; kind?: Sale['kind']; limit?: number } = {},
): Promise<SaleListRow[]> {
  const conditions = [eq(sales.orgId, orgId)]
  if (filters.from) conditions.push(gte(sales.date, filters.from))
  if (filters.to) conditions.push(lte(sales.date, filters.to))
  if (filters.kind) conditions.push(eq(sales.kind, filters.kind))

  const rows = await db
    .select({
      sale: sales,
      customerName: parties.name,
    })
    .from(sales)
    .innerJoin(parties, eq(parties.id, sales.customerId))
    .where(and(...conditions))
    .orderBy(desc(sales.date), desc(sales.number))
    .limit(filters.limit ?? 100)

  const supplierIds = Array.from(new Set(rows.map((r) => r.sale.supplierId).filter((v): v is string => Boolean(v))))
  const supplierNames = new Map<string, string>()
  if (supplierIds.length > 0) {
    const suppliers = await db
      .select({ id: parties.id, name: parties.name })
      .from(parties)
      .where(and(eq(parties.orgId, orgId), inArray(parties.id, supplierIds)))
    for (const s of suppliers) supplierNames.set(s.id, s.name)
  }

  return rows.map((r) => ({
    ...r.sale,
    customerName: r.customerName,
    supplierName: r.sale.supplierId ? (supplierNames.get(r.sale.supplierId) ?? null) : null,
  }))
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

/**
 * ساخت (یا جایگزینی) لینک اشتراک عمومی صافی. توکن خام فقط یک بار به کاربر برمی‌گردد
 * و در دیتابیس هش SHA-256 آن ذخیره می‌شود؛ با ساخت لینک جدید، لینک قبلی باطل می‌شود.
 */
export async function regenerateShareToken(ctx: SessionContext, saleId: string): Promise<string> {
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
    await tx.update(sales).set({ shareToken: hashToken(raw) }).where(eq(sales.id, saleId))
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

/** خواندن عمومی صافی با توکن اشتراک (بدون احراز هویت) — توکن خام هرگز در دیتابیس ذخیره نمی‌شود */
export async function getSharedSale(
  token: string,
): Promise<(SaleDetail & { orgName: string; orgPhone: string | null; orgAddress: string | null }) | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null
  const hash = hashToken(token)
  const rows = await db
    .select({
      sale: sales,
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

  const orgRows = await db
    .select({ name: organizations.name, phone: organizations.phone, address: organizations.address })
    .from(organizations)
    .where(eq(organizations.id, row.sale.orgId))
    .limit(1)
  const org = orgRows[0]

  const [items, expenses, partners] = await Promise.all([
    db.select().from(saleItems).where(eq(saleItems.saleId, row.sale.id)).orderBy(saleItems.sortOrder),
    db.select().from(saleExpenses).where(eq(saleExpenses.saleId, row.sale.id)),
    db
      .select({ partner: salePartners, partnerName: parties.name })
      .from(salePartners)
      .innerJoin(parties, eq(parties.id, salePartners.partnerId))
      .where(eq(salePartners.saleId, row.sale.id)),
  ])

  return {
    sale: row.sale,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerAddress: row.customerAddress,
    supplierName: null,
    supplierPhone: null,
    supplierAddress: null,
    lotTitle: null,
    items,
    expenses,
    partners: partners.map((p) => ({ ...p.partner, partnerName: p.partnerName })),
    orgName: org?.name ?? '',
    orgPhone: org?.phone ?? null,
    orgAddress: org?.address ?? null,
  }
}
