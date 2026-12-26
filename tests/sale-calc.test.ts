import { describe, expect, it } from 'vitest'
import {
  CalcError,
  computePartnerShares,
  computePurchaseLines,
  computeSaleLines,
  weightLineTotal,
} from '@/lib/accounting/sale-calc'

const item = (over: Partial<Parameters<typeof computeSaleLines>[2][number]> = {}) => ({
  description: 'سیب',
  count: 0,
  grossWeightG: 0,
  tareWeightG: 0,
  netWeightG: 0,
  unitPrice: 0,
  commissionBps: 0,
  laborAmount: 0,
  ...over,
})

describe('computeSaleLines', () => {
  it('net_weight mode multiplies kg price by net weight', () => {
    const res = computeSaleLines('commission', 'net_weight', [
      item({ netWeightG: 1500, unitPrice: 100_000, commissionBps: 500, laborAmount: 30_000 }),
    ])
    expect(res.items[0]?.lineTotal).toBe(150_000)
    expect(res.items[0]?.commissionAmount).toBe(7_500)
    expect(res.subtotal).toBe(150_000)
    expect(res.commissionTotal).toBe(7_500)
    expect(res.laborTotal).toBe(30_000)
    expect(res.totalNetWeightG).toBe(1500)
  })

  it('count mode multiplies count by unit price', () => {
    const res = computeSaleLines('trade', 'count', [item({ count: 12, unitPrice: 50_000 })])
    expect(res.items[0]?.lineTotal).toBe(600_000)
    expect(res.commissionTotal).toBe(0)
    expect(res.totalCount).toBe(12)
  })

  it('container mode derives net weight from gross minus tare', () => {
    const res = computeSaleLines('commission', 'container_gross_net', [
      item({ count: 10, grossWeightG: 105_000, tareWeightG: 5_000, netWeightG: 100_000, unitPrice: 80_000 }),
    ])
    expect(res.items[0]?.netWeightG).toBe(100_000)
    expect(res.items[0]?.lineTotal).toBe(8_000_000)
  })

  it('count_net_weight requires both count and weight', () => {
    expect(() => computeSaleLines('trade', 'count_net_weight', [item({ count: 3, netWeightG: 0 })])).toThrow(CalcError)
    const ok = computeSaleLines('trade', 'count_net_weight', [item({ count: 3, netWeightG: 2000, unitPrice: 10_000 })])
    expect(ok.items[0]?.lineTotal).toBe(20_000)
  })

  it('rejects commission larger than the line and negative weights', () => {
    expect(() =>
      computeSaleLines('commission', 'net_weight', [
        item({ netWeightG: 1000, unitPrice: 1000, commissionBps: 10_000, laborAmount: 1 }),
      ]),
    ).toThrow(CalcError)
    expect(() =>
      computeSaleLines('commission', 'net_weight', [item({ grossWeightG: 1000, tareWeightG: 2000, netWeightG: 0 })]),
    ).toThrow(CalcError)
  })

  it('weightLineTotal rounds to the nearest rial', () => {
    expect(weightLineTotal(33_333, 1500)).toBe(50_000)
    expect(weightLineTotal(100_000, 1)).toBe(100)
  })
})

describe('computePurchaseLines', () => {
  it('uses weight when present, count otherwise', () => {
    const res = computePurchaseLines([
      {
        description: 'پرتقال',
        count: 0,
        grossWeightG: 52_000,
        tareWeightG: 2_000,
        netWeightG: 50_000,
        unitPrice: 40_000,
      },
      { description: 'کارتن', count: 5, grossWeightG: 0, tareWeightG: 0, netWeightG: 0, unitPrice: 20_000 },
    ])
    expect(res.items[0]?.lineTotal).toBe(2_000_000)
    expect(res.items[1]?.lineTotal).toBe(100_000)
    expect(res.subtotal).toBe(2_100_000)
    expect(res.totalNetWeightG).toBe(50_000)
    expect(res.totalCount).toBe(5)
  })
})

describe('computePartnerShares', () => {
  it('splits profit by basis points and rejects over-allocation', () => {
    const shares = computePartnerShares(1_000_000, [
      { partnerId: 'a', shareBps: 3000 },
      { partnerId: 'b', shareBps: 2000 },
    ])
    expect(shares[0]?.shareAmount).toBe(300_000)
    expect(shares[1]?.shareAmount).toBe(200_000)
    expect(() =>
      computePartnerShares(1_000_000, [
        { partnerId: 'a', shareBps: 6000 },
        { partnerId: 'b', shareBps: 5000 },
      ]),
    ).toThrow(CalcError)
    expect(() =>
      computePartnerShares(1_000_000, [
        { partnerId: 'a', shareBps: 1000 },
        { partnerId: 'a', shareBps: 1000 },
      ]),
    ).toThrow(CalcError)
  })
})
