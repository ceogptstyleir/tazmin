import { describe, expect, it } from 'vitest'
import {
  assertBalanced,
  cashEntryPosting,
  chequeEventPosting,
  commissionSalePosting,
  computeCommissionTotals,
  computeTradeTotals,
  loanInstallmentPosting,
  loanPosting,
  openingBalancePosting,
  purchasePosting,
  reverseLines,
  settlementPosting,
  supplierNetPayable,
  tradeSalePosting,
  transferPosting,
  UnbalancedPostingError,
  type PostingLine,
} from '@/lib/accounting/postings'

function sum(lines: PostingLine[], side: 'debit' | 'credit'): number {
  return lines.reduce((s, l) => s + (l[side] ?? 0), 0)
}

function lineOf(lines: PostingLine[], accountKey: string, partyId?: string): PostingLine[] {
  return lines.filter((l) => l.accountKey === accountKey && (partyId === undefined || l.partyId === partyId))
}

describe('commissionSalePosting', () => {
  const base = {
    date: '2026-12-25',
    number: 12,
    customerId: 'cust-1',
    supplierId: 'sup-1',
    saleType: 'credit' as const,
    subtotal: 10_000_000,
    commissionTotal: 500_000,
    laborTotal: 100_000,
    expenseTotal: 200_000,
    rounding: 0,
    netTotal: 10_000_000,
    expenses: [{ title: 'کرایه', amount: 200_000, paymentMethod: 'cash' as const, accountId: 'acc-cash' }],
    partners: [{ partnerId: 'p-1', shareAmount: 120_000 }],
  }

  it('produces a balanced entry and posts the customer receivable at the gross sale value', () => {
    const lines = commissionSalePosting(base)
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'))

    // مشتری = مبلغ فروش (+ رُند)
    expect(lineOf(lines, 'receivable', 'cust-1')[0]?.debit).toBe(10_000_000)
    // فروشنده = کل فروش بستانکار و کسورات بدهکار → خالص ۹٬۲۰۰٬۰۰۰
    expect(lineOf(lines, 'payable', 'sup-1').find((l) => l.credit)?.credit).toBe(10_000_000)
    expect(
      lineOf(lines, 'payable', 'sup-1')
        .filter((l) => l.debit)
        .reduce((s, l) => s + (l.debit ?? 0), 0),
    ).toBe(800_000)
    // درآمدها
    expect(lineOf(lines, 'income_commission')[0]?.credit).toBe(500_000)
    expect(lineOf(lines, 'income_labor')[0]?.credit).toBe(100_000)
    expect(lineOf(lines, 'income_freight')[0]?.credit).toBe(200_000)
    // کرایه: هزینه و پرداخت نقد
    expect(lineOf(lines, 'expense_freight')[0]?.debit).toBe(200_000)
    expect(lines.find((l) => l.accountId === 'acc-cash')?.credit).toBe(200_000)
    // سهم شریک
    expect(lineOf(lines, 'profit_distribution')[0]?.debit).toBe(120_000)
    expect(lineOf(lines, 'partner', 'p-1')[0]?.credit).toBe(120_000)
  })

  it('handles rounding up while staying balanced', () => {
    const withRound = computeCommissionTotals({
      subtotal: 1_000_500,
      commissionTotal: 0,
      laborTotal: 0,
      expenseTotal: 0,
      roundingMode: 'nearest_1000',
    })
    expect(withRound.netTotal).toBe(1_001_000)
    expect(withRound.rounding).toBe(500)

    const lines = commissionSalePosting({
      ...base,
      subtotal: 1_000_500,
      commissionTotal: 0,
      laborTotal: 0,
      expenseTotal: 0,
      rounding: 500,
      netTotal: 1_001_000,
      expenses: [],
      partners: [],
    })
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'))
    expect(lineOf(lines, 'income_rounding')[0]?.credit).toBe(500)
  })

  it('rejects inconsistent totals and deductions above subtotal', () => {
    expect(() => commissionSalePosting({ ...base, netTotal: 9_999_999 })).toThrow('inconsistent')
    expect(() => commissionSalePosting({ ...base, commissionTotal: 10_000_000, netTotal: 10_000_000 })).toThrow(
      'Deductions',
    )
  })

  it('supplier net payable is subtotal minus commission, labor and expenses', () => {
    expect(
      supplierNetPayable({
        subtotal: 10_000_000,
        commissionTotal: 500_000,
        laborTotal: 100_000,
        expenseTotal: 200_000,
      }),
    ).toBe(9_200_000)
  })
})

describe('tradeSalePosting', () => {
  it('posts receivable, sales income, COGS and partner share balanced', () => {
    const totals = computeTradeTotals({ subtotal: 5_000_000, roundingMode: 'none' })
    const lines = tradeSalePosting({
      date: '2026-12-25',
      number: 3,
      customerId: 'cust-1',
      subtotal: 5_000_000,
      rounding: totals.rounding,
      netTotal: totals.netTotal,
      cogs: 4_200_000,
      fromStorage: true,
      partners: [{ partnerId: 'p-1', shareAmount: 80_000 }],
    })
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'))
    expect(lineOf(lines, 'income_sales')[0]?.credit).toBe(5_000_000)
    expect(lineOf(lines, 'cogs')[0]?.debit).toBe(4_200_000)
    expect(lineOf(lines, 'inventory_storage')[0]?.credit).toBe(4_200_000)
  })

  it('posts a cash sale as money received in the same entry (no open receivable)', () => {
    const totals = computeTradeTotals({ subtotal: 5_000_000, roundingMode: 'none' })
    const lines = tradeSalePosting({
      date: '2026-12-25',
      number: 4,
      customerId: 'cust-1',
      subtotal: 5_000_000,
      rounding: totals.rounding,
      netTotal: totals.netTotal,
      cogs: 0,
      fromStorage: false,
      partners: [],
      cashAccountId: 'acc-cash',
    })
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'))
    // بدهکار صندوق / بستانکار مشتری به مبلغ کامل → ماندهٔ مشتری صفر می‌ماند
    const cash = lines.filter((l) => l.accountId === 'acc-cash')
    expect(cash.reduce((s, l) => s + (l.debit ?? 0), 0)).toBe(5_000_000)
    expect(cash.reduce((s, l) => s + (l.credit ?? 0), 0)).toBe(0)
    const receivable = lineOf(lines, 'receivable', 'cust-1')
    expect(receivable.reduce((s, l) => s + (l.debit ?? 0) - (l.credit ?? 0), 0)).toBe(0)
    expect(receivable.find((l) => l.credit)?.credit).toBe(5_000_000)
  })

  it('leaves the receivable open when no cash account is given', () => {
    const totals = computeTradeTotals({ subtotal: 5_000_000, roundingMode: 'none' })
    const lines = tradeSalePosting({
      date: '2026-12-25',
      number: 5,
      customerId: 'cust-1',
      subtotal: 5_000_000,
      rounding: totals.rounding,
      netTotal: totals.netTotal,
      cogs: 0,
      fromStorage: false,
      partners: [],
      cashAccountId: null,
    })
    expect(lineOf(lines, 'receivable', 'cust-1').reduce((s, l) => s + (l.debit ?? 0), 0)).toBe(5_000_000)
    expect(lineOf(lines, 'receivable', 'cust-1').some((l) => l.credit)).toBe(false)
  })
})

describe('commission cash sale', () => {
  it('adds the receipt lines to a commission sale without breaking the balance', () => {
    const base = {
      date: '2026-12-25',
      number: 6,
      customerId: 'cust-1',
      supplierId: 'sup-1',
      saleType: 'cash' as const,
      subtotal: 10_000_000,
      commissionTotal: 500_000,
      laborTotal: 100_000,
      expenseTotal: 200_000,
      rounding: 0,
      netTotal: 10_000_000,
      expenses: [{ title: 'کرایه', amount: 200_000, paymentMethod: 'cash' as const, accountId: 'acc-cash' }],
      partners: [],
      cashAccountId: 'acc-cash',
    }
    const lines = commissionSalePosting(base)
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'))
    const receivable = lineOf(lines, 'receivable', 'cust-1')
    expect(receivable.reduce((s, l) => s + (l.debit ?? 0) - (l.credit ?? 0), 0)).toBe(0)
    // صندوق: کرایه بستانکار ۲۰۰٬۰۰۰ و رسید نقدی بدهکار ۱۰٬۰۰۰٬۰۰۰
    const cash = lines.filter((l) => l.accountId === 'acc-cash')
    expect(cash.reduce((s, l) => s + (l.debit ?? 0), 0)).toBe(10_000_000)
    expect(cash.reduce((s, l) => s + (l.credit ?? 0), 0)).toBe(200_000)
  })
})

describe('purchasePosting', () => {
  it('capitalizes expenses for storage purchases and expenses them otherwise', () => {
    const storage = purchasePosting({
      date: '2026-12-25',
      number: 1,
      supplierId: 'sup-1',
      subtotal: 8_000_000,
      expenses: [{ title: 'کرایه', amount: 500_000, paymentMethod: 'cash', accountId: 'acc-cash' }],
      capitalizeExpenses: true,
      partners: [],
    })
    expect(sum(storage, 'debit')).toBe(sum(storage, 'credit'))
    expect(lineOf(storage, 'inventory_storage').reduce((s, l) => s + (l.debit ?? 0), 0)).toBe(8_500_000)
    expect(lineOf(storage, 'expense_freight')).toHaveLength(0)

    const trade = purchasePosting({
      date: '2026-12-25',
      number: 2,
      supplierId: 'sup-1',
      subtotal: 8_000_000,
      expenses: [{ title: 'کرایه', amount: 500_000, paymentMethod: 'cheque' }],
      capitalizeExpenses: false,
      partners: [],
    })
    expect(sum(trade, 'debit')).toBe(sum(trade, 'credit'))
    expect(lineOf(trade, 'expense_freight')[0]?.debit).toBe(500_000)
    expect(lineOf(trade, 'cheques_payable')[0]?.credit).toBe(500_000)
  })
})

describe('settlementPosting', () => {
  it('receipt with cash + cheque + transfer is balanced and credits customer', () => {
    const lines = settlementPosting({
      kind: 'receipt',
      partyId: 'cust-1',
      cashAmount: 1_000_000,
      chequeAmount: 2_000_000,
      transferAmount: 3_000_000,
      cashAccountId: 'acc-cash',
      bankAccountId: 'acc-bank',
    })
    expect(sum(lines, 'debit')).toBe(6_000_000)
    expect(sum(lines, 'credit')).toBe(6_000_000)
    expect(lineOf(lines, 'receivable', 'cust-1')[0]?.credit).toBe(6_000_000)
    expect(lineOf(lines, 'cheques_in_hand')[0]?.debit).toBe(2_000_000)
  })

  it('payment to partner uses partner account', () => {
    const lines = settlementPosting({
      kind: 'payment',
      partyId: 'p-1',
      cashAmount: 500_000,
      chequeAmount: 0,
      transferAmount: 0,
      cashAccountId: 'acc-cash',
      bankAccountId: null,
      partyAccountKey: 'partner',
    })
    expect(lineOf(lines, 'partner', 'p-1')[0]?.debit).toBe(500_000)
    expect(lines.find((l) => l.accountId === 'acc-cash')?.credit).toBe(500_000)
  })
})

describe('cheque lifecycle postings', () => {
  const base = { partyId: 'cust-1', amount: 2_000_000, bankAccountId: 'acc-bank' }

  it('received: in_hand → deposited → cleared', () => {
    const deposit = chequeEventPosting({ ...base, direction: 'received', from: 'in_hand', to: 'deposited' })
    expect(lineOf(deposit, 'cheques_in_collection')[0]?.debit).toBe(2_000_000)
    expect(lineOf(deposit, 'cheques_in_hand')[0]?.credit).toBe(2_000_000)

    const clear = chequeEventPosting({ ...base, direction: 'received', from: 'deposited', to: 'cleared' })
    expect(clear.find((l) => l.accountId === 'acc-bank')?.debit).toBe(2_000_000)
    expect(lineOf(clear, 'cheques_in_collection')[0]?.credit).toBe(2_000_000)
  })

  it('received: deposited → bounced returns the claim to the customer', () => {
    const bounced = chequeEventPosting({ ...base, direction: 'received', from: 'deposited', to: 'bounced' })
    expect(lineOf(bounced, 'receivable', 'cust-1')[0]?.debit).toBe(2_000_000)
    expect(lineOf(bounced, 'cheques_in_collection')[0]?.credit).toBe(2_000_000)
  })

  it('issued: issued → paid / canceled', () => {
    const paid = chequeEventPosting({ ...base, direction: 'issued', from: 'issued', to: 'paid' })
    expect(lineOf(paid, 'cheques_payable')[0]?.debit).toBe(2_000_000)
    expect(paid.find((l) => l.accountId === 'acc-bank')?.credit).toBe(2_000_000)

    const canceled = chequeEventPosting({ ...base, direction: 'issued', from: 'issued', to: 'canceled' })
    expect(lineOf(canceled, 'cheques_payable')[0]?.debit).toBe(2_000_000)
    expect(lineOf(canceled, 'payable', 'cust-1')[0]?.credit).toBe(2_000_000)
  })

  it('rejects invalid transitions', () => {
    expect(() => chequeEventPosting({ ...base, direction: 'received', from: 'cleared', to: 'deposited' })).toThrow(
      'Invalid',
    )
  })
})

describe('other postings', () => {
  it('transfer moves money between accounts', () => {
    const lines = transferPosting({ fromAccountId: 'acc-cash', toAccountId: 'acc-bank', amount: 900_000 })
    expect(lines.find((l) => l.accountId === 'acc-bank')?.debit).toBe(900_000)
    expect(lines.find((l) => l.accountId === 'acc-cash')?.credit).toBe(900_000)
  })

  it('loan and installment', () => {
    const loan = loanPosting({ amount: 10_000_000, accountId: 'acc-bank', lender: 'بانک ملت' })
    expect(sum(loan, 'debit')).toBe(10_000_000)
    const inst = loanInstallmentPosting({ principal: 900_000, interest: 100_000, accountId: 'acc-bank' })
    expect(lineOf(inst, 'loan')[0]?.debit).toBe(900_000)
    expect(lineOf(inst, 'expense_bank')[0]?.debit).toBe(100_000)
    expect(inst.find((l) => l.accountId === 'acc-bank')?.credit).toBe(1_000_000)
  })

  it('cash entries for each kind are balanced', () => {
    for (const kind of ['bank_profit', 'salary', 'general_expense', 'other_income'] as const) {
      const lines = cashEntryPosting({ kind, amount: 100_000, accountId: 'acc-cash', title: 'تست', partyId: 'emp-1' })
      expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'))
    }
  })

  it('opening balance handles both signs', () => {
    const debit = openingBalancePosting({ partyId: 'cust-1', partyAccountKey: 'receivable', balance: 500_000 })
    expect(lineOf(debit, 'receivable', 'cust-1')[0]?.debit).toBe(500_000)
    const credit = openingBalancePosting({ partyId: 'sup-1', partyAccountKey: 'payable', balance: -700_000 })
    expect(lineOf(credit, 'payable', 'sup-1')[0]?.credit).toBe(700_000)
    expect(lineOf(credit, 'equity')[0]?.debit).toBe(700_000)
  })

  it('reverseLines swaps debit and credit', () => {
    const original = transferPosting({ fromAccountId: 'a', toAccountId: 'b', amount: 1000 })
    const reversed = reverseLines(original)
    expect(reversed[0]?.credit).toBe(1000)
    expect(reversed[1]?.debit).toBe(1000)
    assertBalanced(reversed)
  })
})

describe('assertBalanced', () => {
  it('throws on unbalanced lines', () => {
    expect(() => assertBalanced([{ debit: 100 }, { credit: 90 }])).toThrow(UnbalancedPostingError)
    expect(() => assertBalanced([{ debit: 100, credit: 100 }])).toThrow()
    expect(() => assertBalanced([{ debit: 0, credit: 0 }])).toThrow()
    expect(() => assertBalanced([{ debit: 100 }, { credit: 100 }])).not.toThrow()
  })
})
