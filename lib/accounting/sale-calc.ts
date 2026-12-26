/**
 * محاسبهٔ خالص ردیف‌های فروش و خرید — توابع خالص و قابل تست.
 * همهٔ مبالغ ریال و وزن‌ها گرم هستند.
 */
import type { SaleKind, SaleMode } from '@/lib/domain'
import { applyBps } from '@/lib/money'

export class CalcError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CalcError'
  }
}

export type RawSaleItem = {
  productId?: string | null
  description: string
  count: number
  grossWeightG: number
  tareWeightG: number
  netWeightG: number
  unitPrice: number
  commissionBps: number
  laborAmount: number
}

export type ComputedSaleItem = {
  productId: string | null
  description: string
  count: number
  grossWeightG: number
  tareWeightG: number
  netWeightG: number
  unitPrice: number
  lineTotal: number
  commissionBps: number
  commissionAmount: number
  laborAmount: number
}

export type ComputedSale = {
  items: ComputedSaleItem[]
  subtotal: number
  commissionTotal: number
  laborTotal: number
  totalNetWeightG: number
  totalCount: number
}

/** قیمت کیلویی × وزن گرم → مبلغ ریالی (رُند به نزدیک‌ترین ریال) */
export function weightLineTotal(unitPricePerKg: number, netWeightG: number): number {
  return Math.round((unitPricePerKg * netWeightG) / 1000)
}

export function computeSaleLines(
  kind: SaleKind,
  mode: SaleMode,
  items: readonly RawSaleItem[],
): ComputedSale {
  if (items.length === 0) throw new CalcError('حداقل یک ردیف بار لازم است')

  const computed: ComputedSaleItem[] = []
  let subtotal = 0
  let commissionTotal = 0
  let laborTotal = 0
  let totalNetWeightG = 0
  let totalCount = 0

  items.forEach((item, index) => {
    const row = index + 1
    const netWeightG = item.grossWeightG > 0 ? item.grossWeightG - item.tareWeightG : item.netWeightG
    if (netWeightG < 0) throw new CalcError(`ردیف ${row}: وزن خالص منفی است`)
    if (item.grossWeightG > 0 && item.tareWeightG > item.grossWeightG) {
      throw new CalcError(`ردیف ${row}: وزن ظرف از وزن با ظرف بیشتر است`)
    }
    if (item.count < 0 || !Number.isInteger(item.count)) throw new CalcError(`ردیف ${row}: تعداد نامعتبر است`)
    if (item.unitPrice < 0 || !Number.isSafeInteger(item.unitPrice)) {
      throw new CalcError(`ردیف ${row}: قیمت واحد نامعتبر است`)
    }

    let lineTotal: number
    switch (mode) {
      case 'count':
        if (item.count <= 0) throw new CalcError(`ردیف ${row}: در حالت «تعداد»، تعداد باید بزرگ‌تر از صفر باشد`)
        lineTotal = item.count * item.unitPrice
        break
      case 'net_weight':
        if (netWeightG <= 0) throw new CalcError(`ردیف ${row}: وزن خالص باید بزرگ‌تر از صفر باشد`)
        lineTotal = weightLineTotal(item.unitPrice, netWeightG)
        break
      case 'count_net_weight':
        if (item.count <= 0) throw new CalcError(`ردیف ${row}: تعداد باید بزرگ‌تر از صفر باشد`)
        if (netWeightG <= 0) throw new CalcError(`ردیف ${row}: وزن خالص باید بزرگ‌تر از صفر باشد`)
        lineTotal = weightLineTotal(item.unitPrice, netWeightG)
        break
      case 'container_gross_net':
        if (item.count <= 0) throw new CalcError(`ردیف ${row}: تعداد ظرف باید بزرگ‌تر از صفر باشد`)
        if (item.grossWeightG <= 0) throw new CalcError(`ردیف ${row}: وزن با ظرف باید بزرگ‌تر از صفر باشد`)
        if (netWeightG <= 0) throw new CalcError(`ردیف ${row}: وزن خالص باید بزرگ‌تر از صفر باشد`)
        lineTotal = weightLineTotal(item.unitPrice, netWeightG)
        break
    }

    if (!Number.isSafeInteger(lineTotal)) throw new CalcError(`ردیف ${row}: مبلغ ردیف بیش از حد مجاز است`)

    const isCommission = kind === 'commission'
    const commissionAmount = isCommission ? applyBps(lineTotal, item.commissionBps) : 0
    const laborAmount = isCommission ? item.laborAmount : 0

    if (isCommission) {
      if (commissionAmount > lineTotal) throw new CalcError(`ردیف ${row}: کارمزد نمی‌تواند از مبلغ ردیف بیشتر باشد`)
      if (laborAmount > lineTotal) throw new CalcError(`ردیف ${row}: دستمزد کارگری نمی‌تواند از مبلغ ردیف بیشتر باشد`)
      if (commissionAmount + laborAmount > lineTotal) {
        throw new CalcError(`ردیف ${row}: جمع کارمزد و دستمزد از مبلغ ردیف بیشتر است`)
      }
    }

    subtotal += lineTotal
    commissionTotal += commissionAmount
    laborTotal += laborAmount
    totalNetWeightG += netWeightG
    totalCount += item.count

    if (!Number.isSafeInteger(subtotal)) throw new CalcError('جمع سند بیش از حد مجاز است')

    computed.push({
      productId: item.productId ?? null,
      description: item.description,
      count: item.count,
      grossWeightG: item.grossWeightG,
      tareWeightG: item.tareWeightG,
      netWeightG,
      unitPrice: item.unitPrice,
      lineTotal,
      commissionBps: isCommission ? item.commissionBps : 0,
      commissionAmount,
      laborAmount,
    })
  })

  return { items: computed, subtotal, commissionTotal, laborTotal, totalNetWeightG, totalCount }
}

export type RawPurchaseItem = {
  productId?: string | null
  description: string
  count: number
  grossWeightG: number
  tareWeightG: number
  netWeightG: number
  unitPrice: number
}

export type ComputedPurchaseItem = {
  productId: string | null
  description: string
  count: number
  grossWeightG: number
  tareWeightG: number
  netWeightG: number
  unitPrice: number
  lineTotal: number
}

/** خرید همیشه بر مبنای وزن خالص یا تعداد است؛ اگر وزن خالص > ۰ باشد کیلویی، وگرنه تعدادی */
export function computePurchaseLines(items: readonly RawPurchaseItem[]): {
  items: ComputedPurchaseItem[]
  subtotal: number
  totalNetWeightG: number
  totalCount: number
} {
  if (items.length === 0) throw new CalcError('حداقل یک ردیف بار لازم است')
  const computed: ComputedPurchaseItem[] = []
  let subtotal = 0
  let totalNetWeightG = 0
  let totalCount = 0

  items.forEach((item, index) => {
    const row = index + 1
    const netWeightG = item.grossWeightG > 0 ? item.grossWeightG - item.tareWeightG : item.netWeightG
    if (netWeightG < 0) throw new CalcError(`ردیف ${row}: وزن خالص منفی است`)
    if (item.unitPrice < 0) throw new CalcError(`ردیف ${row}: قیمت واحد نامعتبر است`)

    let lineTotal: number
    if (netWeightG > 0) {
      lineTotal = weightLineTotal(item.unitPrice, netWeightG)
    } else if (item.count > 0) {
      lineTotal = item.count * item.unitPrice
    } else {
      throw new CalcError(`ردیف ${row}: وزن خالص یا تعداد باید بزرگ‌تر از صفر باشد`)
    }
    if (!Number.isSafeInteger(lineTotal)) throw new CalcError(`ردیف ${row}: مبلغ ردیف بیش از حد مجاز است`)

    subtotal += lineTotal
    totalNetWeightG += netWeightG
    totalCount += item.count
    computed.push({
      productId: item.productId ?? null,
      description: item.description,
      count: item.count,
      grossWeightG: item.grossWeightG,
      tareWeightG: item.tareWeightG,
      netWeightG,
      unitPrice: item.unitPrice,
      lineTotal,
    })
  })

  return { items: computed, subtotal, totalNetWeightG, totalCount }
}

/**
 * سهم شرکا: درصد سهم از «سود سند» محاسبه می‌شود.
 * جمع درصدها نمی‌تواند از ۱۰۰٪ بیشتر باشد.
 */
export function computePartnerShares(
  profitBase: number,
  partners: readonly { partnerId: string; shareBps: number }[],
): { partnerId: string; shareBps: number; shareAmount: number }[] {
  const totalBps = partners.reduce((s, p) => s + p.shareBps, 0)
  if (totalBps > 10_000) throw new CalcError('جمع سهم شرکا نمی‌تواند از ۱۰۰٪ بیشتر باشد')
  if (new Set(partners.map((p) => p.partnerId)).size !== partners.length) {
    throw new CalcError('هر شریک فقط یک بار در سند قابل ثبت است')
  }
  const base = Math.max(0, profitBase)
  return partners.map((p) => ({
    partnerId: p.partnerId,
    shareBps: p.shareBps,
    shareAmount: applyBps(base, p.shareBps),
  }))
}
