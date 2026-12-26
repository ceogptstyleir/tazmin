import 'server-only'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { parties, saleItems, sales, storageLots, type StorageLot } from '@/lib/db/schema'
import { NotFoundError } from '@/lib/errors'

export type LotRow = StorageLot & { supplierName: string; soldWeightG: number }

/** فهرست بارهای سردخانه با وزن و بهای فروش‌رفته */
export async function listLots(orgId: string, filters: { status?: 'open' | 'closed' } = {}): Promise<LotRow[]> {
  const conditions = [eq(storageLots.orgId, orgId)]
  if (filters.status) conditions.push(eq(storageLots.status, filters.status))

  const rows = await db
    .select({ lot: storageLots, supplierName: parties.name })
    .from(storageLots)
    .innerJoin(parties, eq(parties.id, storageLots.supplierId))
    .where(and(...conditions))
    .orderBy(asc(storageLots.status), desc(storageLots.date), desc(storageLots.lotNo))

  // وزن فروش‌رفته فقط برای بارهای همین فهرست، با تجمیع در SQL (نه خواندن همهٔ ردیف‌های فروش)
  const lotIds = rows.map((r) => r.lot.id)
  const sold = lotIds.length
    ? await db
        .select({ lotId: sales.lotId, weight: sql<string>`coalesce(sum(${saleItems.netWeightG}), 0)` })
        .from(sales)
        .innerJoin(saleItems, eq(saleItems.saleId, sales.id))
        .where(
          and(
            eq(sales.orgId, orgId),
            eq(sales.kind, 'storage'),
            eq(sales.status, 'posted'),
            inArray(sales.lotId, lotIds),
          ),
        )
        .groupBy(sales.lotId)
    : []

  const soldByLot = new Map<string, number>()
  for (const s of sold) {
    if (!s.lotId) continue
    soldByLot.set(s.lotId, Number(s.weight))
  }

  return rows.map((r) => ({
    ...r.lot,
    supplierName: r.supplierName,
    soldWeightG: soldByLot.get(r.lot.id) ?? 0,
  }))
}

export type LotDetail = {
  lot: StorageLot
  supplierName: string
  sales: {
    id: string
    number: number
    date: string
    customerName: string
    weightG: number
    amount: number
    avgSalePricePerKg: number
  }[]
}

/** جزئیات یک بار: فروش‌های تفکیک‌شده و میانگین قیمت فروش هر کیلوگرم */
export async function getLotDetail(orgId: string, lotId: string): Promise<LotDetail | null> {
  const rows = await db
    .select({ lot: storageLots, supplierName: parties.name })
    .from(storageLots)
    .innerJoin(parties, eq(parties.id, storageLots.supplierId))
    .where(and(eq(storageLots.orgId, orgId), eq(storageLots.id, lotId)))
    .limit(1)
  const row = rows[0]
  if (!row) return null

  const saleRows = await db
    .select({
      id: sales.id,
      number: sales.number,
      date: sales.date,
      netTotal: sales.netTotal,
      customerName: parties.name,
      weightG: saleItems.netWeightG,
    })
    .from(sales)
    .innerJoin(saleItems, eq(saleItems.saleId, sales.id))
    .innerJoin(parties, eq(parties.id, sales.customerId))
    .where(and(eq(sales.orgId, orgId), eq(sales.lotId, lotId), eq(sales.status, 'posted')))
    .orderBy(asc(sales.date), asc(sales.number))

  // تجمیع ردیف‌های یک سند
  const bySale = new Map<string, LotDetail['sales'][number]>()
  for (const s of saleRows) {
    const existing = bySale.get(s.id)
    if (existing) {
      existing.weightG += s.weightG
      existing.amount += s.netTotal
      existing.avgSalePricePerKg = existing.weightG > 0 ? Math.round((existing.amount * 1000) / existing.weightG) : 0
    } else {
      bySale.set(s.id, {
        id: s.id,
        number: s.number,
        date: s.date,
        customerName: s.customerName,
        weightG: s.weightG,
        amount: s.netTotal,
        avgSalePricePerKg: s.weightG > 0 ? Math.round((s.netTotal * 1000) / s.weightG) : 0,
      })
    }
  }

  return { lot: row.lot, supplierName: row.supplierName, sales: Array.from(bySale.values()) }
}

export async function requireOpenLot(orgId: string, lotId: string): Promise<StorageLot> {
  const rows = await db
    .select()
    .from(storageLots)
    .where(and(eq(storageLots.orgId, orgId), eq(storageLots.id, lotId)))
    .limit(1)
  if (!rows[0]) throw new NotFoundError('بار سردخانه پیدا نشد.')
  return rows[0]
}
