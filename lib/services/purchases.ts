import 'server-only'
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import {
  parties,
  purchaseExpenses,
  purchaseItems,
  purchasePartners,
  purchases,
  storageLots,
  type Purchase,
  type PurchaseExpense,
  type PurchaseItem,
  type PurchasePartner,
} from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors'
import {
  cancelCheques,
  expenseChequeIds,
  getOrgSettings,
  insertCheque,
  parseInput,
  requireMoneyAccount,
  requireOwnedProducts,
  requireParty,
} from '@/lib/services/common'
import { loadChart, nextDocumentNumber, postJournalEntry, reverseDocument } from '@/lib/accounting/ledger'
import { purchasePosting } from '@/lib/accounting/postings'
import { CalcError, computePartnerShares, computePurchaseLines } from '@/lib/accounting/sale-calc'
import { createPurchaseSchema, type CreatePurchaseInput } from '@/lib/validation/schemas'
import { pageBounds, pageResult, type PageInput, type PageResult } from '@/lib/pagination'
import { assertPermission } from '@/lib/auth-guards'

function calc<T>(fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (e instanceof CalcError) throw new ValidationError(e.message)
    throw e
  }
}

function cleanReason(reason: unknown): string {
  if (typeof reason !== 'string') throw new ValidationError('دلیل ابطال را بنویسید.')
  const cleaned = reason.trim()
  if (cleaned.length < 3 || cleaned.length > 255) throw new ValidationError('دلیل ابطال را بنویسید (حداقل ۳ کاراکتر).')
  return cleaned
}

export async function createPurchase(ctx: SessionContext, rawInput: unknown): Promise<{ id: string; number: number }> {
  assertPermission(ctx, 'purchases.create')
  const input = parseInput(createPurchaseSchema, rawInput) as CreatePurchaseInput

  return db.transaction(async (tx) => {
    await getOrgSettings(tx, ctx.orgId)
    const chart = await loadChart(tx, ctx.orgId)
    const supplier = await requireParty(tx, ctx.orgId, input.supplierId, ['supplier'])
    await requireOwnedProducts(
      tx,
      ctx.orgId,
      input.items.map((i) => i.productId),
    )

    const computed = calc(() =>
      computePurchaseLines(
        input.items.map((i) => ({
          productId: i.productId ?? null,
          description: i.description,
          count: i.count,
          grossWeightG: i.grossWeightG,
          tareWeightG: i.tareWeightG,
          netWeightG: i.netWeightG,
          unitPrice: i.unitPrice,
        })),
      ),
    )
    const expenseTotal = input.expenses.reduce((s, e) => s + e.amount, 0)
    const total = computed.subtotal + expenseTotal

    const purchaseId = crypto.randomUUID()
    const number = await nextDocumentNumber(tx, ctx.orgId, 'purchase')

    const expenseRows: (typeof purchaseExpenses.$inferInsert)[] = []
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
          partyId: supplier.id,
          settlementId: null,
          cheque: e.cheque,
          amount: e.amount,
          accountId: chart.money.find((m) => m.subtype === 'bank')?.id ?? null,
          description: `کرایه/مخارج سند خرید شماره ${number}`,
        })
      }
      expenseRows.push({
        orgId: ctx.orgId,
        purchaseId,
        title: e.title,
        amount: e.amount,
        expenseDate: e.expenseDate,
        paymentMethod: e.paymentMethod,
        accountId,
        chequeId,
      })
    }

    // شرکای سند خرید: درصد سهم ثبت می‌شود؛ تقسیم سود در زمان فروش/تقسیم سود انجام می‌شود
    const partnerRows = calc(() => computePartnerShares(0, input.partners))

    const lines = purchasePosting({
      date: input.date,
      number,
      supplierId: supplier.id,
      subtotal: computed.subtotal,
      expenses: input.expenses.map((e, i) => ({
        title: e.title,
        amount: e.amount,
        paymentMethod: e.paymentMethod,
        accountId: expenseRows[i]?.accountId ?? null,
      })),
      capitalizeExpenses: input.kind === 'storage',
      partners: [],
    })

    const label = input.kind === 'storage' ? `خرید به سردخانه شماره ${number}` : `خرید شماره ${number}`

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: 'purchase',
      date: input.date,
      description: `${label} — ${supplier.name}`,
      refType: 'purchase',
      refId: purchaseId,
      lines,
    })

    await tx.insert(purchases).values({
      id: purchaseId,
      orgId: ctx.orgId,
      number,
      kind: input.kind,
      supplierId: supplier.id,
      date: input.date,
      subtotal: computed.subtotal,
      expenseTotal,
      total,
      notes: input.notes || null,
      journalEntryId,
      createdBy: ctx.userId,
    })

    await tx.insert(purchaseItems).values(
      computed.items.map((item, index) => ({
        orgId: ctx.orgId,
        purchaseId,
        productId: item.productId,
        description: item.description,
        count: item.count,
        grossWeightG: item.grossWeightG,
        tareWeightG: item.tareWeightG,
        netWeightG: item.netWeightG,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
        sortOrder: index,
      })),
    )
    if (expenseRows.length > 0) await tx.insert(purchaseExpenses).values(expenseRows)
    if (partnerRows.length > 0) {
      await tx.insert(purchasePartners).values(
        partnerRows.map((p) => ({
          orgId: ctx.orgId,
          purchaseId,
          partnerId: p.partnerId,
          shareBps: p.shareBps,
          shareAmount: 0,
        })),
      )
    }

    if (input.kind === 'storage') {
      const first = computed.items[0]
      await tx.insert(storageLots).values({
        id: crypto.randomUUID(),
        orgId: ctx.orgId,
        lotNo: `L-${number}`,
        title: input.lotTitle,
        supplierId: supplier.id,
        productId: first?.productId ?? null,
        productName: input.productName || first?.description || 'بار',
        date: input.date,
        inboundWeightG: computed.totalNetWeightG,
        remainingWeightG: computed.totalNetWeightG,
        costTotal: total,
        remainingCost: total,
        avgCostPerKg: Math.round((total * 1000) / computed.totalNetWeightG),
        expensesTotal: expenseTotal,
        purchaseId,
        status: 'open',
      })
    }

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'purchase.create',
      entityType: 'purchase',
      entityId: purchaseId,
      summary: `${label} از ${supplier.name} — ${total} ریال`,
      meta: { kind: input.kind, total },
    })

    return { id: purchaseId, number }
  })
}

/** ابطال سند خرید: سند معکوس در دفتر (تاریخ امروز به وقت تهران) + بستن بار سردخانه + ابطال چک‌های مخارج */
export async function voidPurchase(ctx: SessionContext, purchaseId: string, reason: unknown): Promise<void> {
  assertPermission(ctx, 'purchases.void')
  const cleanReasonValue = cleanReason(reason)

  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(purchases)
      .where(and(eq(purchases.orgId, ctx.orgId), eq(purchases.id, purchaseId)))
      .for('update')
    const purchase = rows[0]
    if (!purchase) throw new NotFoundError('سند خرید پیدا نشد.')
    if (purchase.status === 'void') throw new ConflictError('این سند قبلاً ابطال شده است.')
    if (!purchase.journalEntryId) throw new ConflictError('سند دفتر کل یافت نشد.')

    if (purchase.kind === 'storage') {
      const lotRows = await tx
        .select()
        .from(storageLots)
        .where(and(eq(storageLots.orgId, ctx.orgId), eq(storageLots.purchaseId, purchase.id)))
        .for('update')
      const lot = lotRows[0]
      if (lot && lot.remainingWeightG !== lot.inboundWeightG) {
        throw new ConflictError('از این بار سردخانه فروش انجام شده و قابل ابطال نیست.')
      }
      if (lot) {
        await tx
          .update(storageLots)
          .set({ remainingWeightG: 0, remainingCost: 0, status: 'closed', updatedAt: new Date() })
          .where(eq(storageLots.id, lot.id))
      }
    }

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: purchase.journalEntryId,
      originalDate: purchase.date,
      description: `ابطال سند خرید شماره ${purchase.number} — ${cleanReasonValue}`,
    })

    await cancelCheques(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      chequeIds: await expenseChequeIds(tx, 'purchase', purchase.id, ctx.orgId),
      journalEntryId: voidEntryId,
      note: `ابطال سند خرید شماره ${purchase.number}`,
    })

    await tx
      .update(purchases)
      .set({ status: 'void', voidEntryId, updatedAt: new Date() })
      .where(eq(purchases.id, purchase.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'purchase.void',
      entityType: 'purchase',
      entityId: purchase.id,
      summary: `ابطال خرید شماره ${purchase.number} — ${cleanReasonValue}`,
    })
  })
}

export type PurchaseListRow = Purchase & { supplierName: string }

export type PurchaseListResult = PageResult<PurchaseListRow> & { postedTotal: number }

export async function listPurchases(
  orgId: string,
  filters: { from?: string; to?: string; kind?: Purchase['kind'] } & PageInput = {},
): Promise<PurchaseListResult> {
  const conditions = [eq(purchases.orgId, orgId)]
  if (filters.from) conditions.push(gte(purchases.date, filters.from))
  if (filters.to) conditions.push(lte(purchases.date, filters.to))
  if (filters.kind) conditions.push(eq(purchases.kind, filters.kind))
  const where = and(...conditions)
  const bounds = pageBounds(filters)

  const [rows, aggregates] = await Promise.all([
    db
      .select({ purchase: purchases, supplierName: parties.name })
      .from(purchases)
      .innerJoin(parties, eq(parties.id, purchases.supplierId))
      .where(where)
      .orderBy(desc(purchases.date), desc(purchases.number))
      .limit(bounds.limit)
      .offset(bounds.offset),
    db
      .select({
        total: sql<string>`count(*)`,
        postedTotal: sql<string>`coalesce(sum(case when ${purchases.status} = 'posted' then ${purchases.total} else 0 end), 0)`,
      })
      .from(purchases)
      .where(where),
  ])

  return {
    ...pageResult(
      rows.map((r) => ({ ...r.purchase, supplierName: r.supplierName })),
      Number(aggregates[0]?.total ?? 0),
      bounds,
    ),
    postedTotal: Number(aggregates[0]?.postedTotal ?? 0),
  }
}

export type PurchaseDetail = {
  purchase: Purchase
  supplierName: string
  supplierPhone: string | null
  supplierAddress: string | null
  items: PurchaseItem[]
  expenses: PurchaseExpense[]
  partners: (PurchasePartner & { partnerName: string })[]
  lot: { id: string; title: string; lotNo: string } | null
}

export async function getPurchaseDetail(orgId: string, purchaseId: string): Promise<PurchaseDetail | null> {
  const rows = await db
    .select({
      purchase: purchases,
      supplierName: parties.name,
      supplierPhone: parties.phone,
      supplierAddress: parties.address,
    })
    .from(purchases)
    .innerJoin(parties, eq(parties.id, purchases.supplierId))
    .where(and(eq(purchases.orgId, orgId), eq(purchases.id, purchaseId)))
    .limit(1)
  const row = rows[0]
  if (!row) return null

  const [items, expenses, partners, lots] = await Promise.all([
    db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchaseId)).orderBy(purchaseItems.sortOrder),
    db.select().from(purchaseExpenses).where(eq(purchaseExpenses.purchaseId, purchaseId)),
    db
      .select({ partner: purchasePartners, partnerName: parties.name })
      .from(purchasePartners)
      .innerJoin(parties, eq(parties.id, purchasePartners.partnerId))
      .where(eq(purchasePartners.purchaseId, purchaseId)),
    db
      .select({ id: storageLots.id, title: storageLots.title, lotNo: storageLots.lotNo })
      .from(storageLots)
      .where(eq(storageLots.purchaseId, purchaseId))
      .limit(1),
  ])

  return {
    purchase: row.purchase,
    supplierName: row.supplierName,
    supplierPhone: row.supplierPhone,
    supplierAddress: row.supplierAddress,
    items,
    expenses,
    partners: partners.map((p) => ({ ...p.partner, partnerName: p.partnerName })),
    lot: lots[0] ?? null,
  }
}
