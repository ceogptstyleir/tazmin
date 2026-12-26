/**
 * موتور ثبت اسناد — توابع خالص (بدون دیتابیس) که خطوط دفتر کل را می‌سازند.
 * هر تابع یا خطوط متوازن برمی‌گرداند یا خطا می‌دهد؛ هیچ‌گاه سند ناتراز تولید نمی‌شود.
 *
 * قرارداد علامت‌ها: debit و credit همیشه عدد صحیح نامنفی (ریال).
 * در هر خط فقط یکی از debit/credit می‌تواند مثبت باشد.
 */
import type { JournalType, PaymentMethod, RoundingMode, SaleType } from '@/lib/domain'
import { roundAmount } from '@/lib/money'
import type { SystemAccountKey } from '@/lib/accounting/chart'

export type PostingLine = {
  /** حساب سیستمی (با کلید) */
  accountKey?: SystemAccountKey
  /** حساب مشخص (صندوق/بانک) — جایگزین accountKey */
  accountId?: string
  partyId?: string | null
  debit?: number
  credit?: number
  memo?: string
}

export type ResolvedLine = {
  accountId: string
  partyId: string | null
  debit: number
  credit: number
  memo: string | null
}

export class UnbalancedPostingError extends Error {
  constructor(
    public readonly debit: number,
    public readonly credit: number,
  ) {
    super(`Unbalanced posting: debit=${debit} credit=${credit}`)
    this.name = 'UnbalancedPostingError'
  }
}

export function assertBalanced(lines: readonly { debit?: number; credit?: number }[]): void {
  let debit = 0
  let credit = 0
  for (const line of lines) {
    const d = line.debit ?? 0
    const c = line.credit ?? 0
    if (!Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0) {
      throw new Error('Invalid line amount')
    }
    if (d > 0 && c > 0) throw new Error('A line cannot have both debit and credit')
    if (d === 0 && c === 0) throw new Error('Zero-amount line is not allowed')
    debit += d
    credit += c
  }
  if (debit !== credit) throw new UnbalancedPostingError(debit, credit)
  if (debit === 0) throw new Error('Posting has no lines')
}

function dr(
  account: { accountKey?: SystemAccountKey; accountId?: string },
  amount: number,
  partyId?: string | null,
  memo?: string,
): PostingLine {
  return { ...account, debit: amount, partyId: partyId ?? null, memo }
}

function cr(
  account: { accountKey?: SystemAccountKey; accountId?: string },
  amount: number,
  partyId?: string | null,
  memo?: string,
): PostingLine {
  return { ...account, credit: amount, partyId: partyId ?? null, memo }
}

const key = (accountKey: SystemAccountKey) => ({ accountKey })
const acc = (accountId: string) => ({ accountId })

/** خطوط تسویه با حساب‌های پولی (نقد/بانک/دسته‌چک) */
function paymentLines(
  method: PaymentMethod,
  accountId: string | null | undefined,
  amount: number,
  memo: string,
  direction: 'out' | 'in',
): PostingLine[] {
  if (amount <= 0) return []
  const target =
    method === 'cheque'
      ? key('cheques_payable')
      : accountId
        ? acc(accountId)
        : method === 'cash'
          ? key('cash')
          : key('bank')
  return direction === 'out' ? [cr(target, amount, null, memo)] : [dr(target, amount, null, memo)]
}

/* ────────────────────────── محاسبهٔ جمع‌های سند ────────────────────────── */

export type CommissionTotalsInput = {
  subtotal: number
  commissionTotal: number
  laborTotal: number
  expenseTotal: number
  roundingMode: RoundingMode
}

/**
 * صافی حق‌العمل:
 * - مشتری بابت بار فروخته‌شده کل مبلغ فروش را می‌پردازد (با رُند).
 * - فروشندهٔ بار = مبلغ فروش − کارمزد − دستمزد کارگری − کرایه و مخارج.
 * خروجی: netTotal (مبلغ نهایی مشتری) و rounding (اختلاف رُند؛ مثبت = به نفع صندوق).
 */
export function computeCommissionTotals(input: CommissionTotalsInput): { netTotal: number; rounding: number } {
  const { rounded, diff } = roundAmount(input.subtotal, input.roundingMode)
  return { netTotal: rounded, rounding: diff }
}

/** مبلغ خالص قابل پرداخت به فروشندهٔ بار در سند حق‌العمل */
export function supplierNetPayable(input: {
  subtotal: number
  commissionTotal: number
  laborTotal: number
  expenseTotal: number
}): number {
  return input.subtotal - input.commissionTotal - input.laborTotal - input.expenseTotal
}

export function computeTradeTotals(input: { subtotal: number; roundingMode: RoundingMode }): {
  netTotal: number
  rounding: number
} {
  const { rounded, diff } = roundAmount(input.subtotal, input.roundingMode)
  return { netTotal: rounded, rounding: diff }
}

/* ────────────────────────── خطوط کمکی ────────────────────────── */

/** اختلاف رُند: مثبت → بستانکار «رُند صافی»، منفی → بدهکار آن */
function roundingLine(rounding: number): PostingLine[] {
  if (rounding === 0) return []
  return rounding > 0
    ? [cr(key('income_rounding'), rounding, null, 'اختلاف رُند به نفع صندوق')]
    : [dr(key('income_rounding'), -rounding, null, 'اختلاف رُند به ضرر صندوق')]
}

/** سهم شرکای سند: بدهکار «تقسیم سود» / بستانکار «حساب شریک» */
function partnerLines(partners: readonly { partnerId: string; shareAmount: number }[]): PostingLine[] {
  const lines: PostingLine[] = []
  for (const p of partners) {
    if (p.shareAmount <= 0) continue
    lines.push(dr(key('profit_distribution'), p.shareAmount, null, 'سهم شریک از سود سند'))
    lines.push(cr(key('partner'), p.shareAmount, p.partnerId, 'سهم شریک از سود سند'))
  }
  return lines
}

export type ExpenseInput = {
  title: string
  amount: number
  paymentMethod: PaymentMethod
  accountId?: string | null
}

/* ────────────────────────── فروش حق‌العمل ────────────────────────── */

export type CommissionSalePostingInput = {
  date: string
  number: number
  customerId: string
  supplierId: string
  saleType: SaleType
  subtotal: number
  commissionTotal: number
  laborTotal: number
  expenseTotal: number
  rounding: number
  netTotal: number
  expenses: readonly ExpenseInput[]
  partners: readonly { partnerId: string; shareAmount: number }[]
  /** حساب صندوق فروش نقدی؛ اگر داده شود رسید نقد مشتری در همان سند ثبت می‌شود */
  cashAccountId?: string | null
}

export function commissionSalePosting(input: CommissionSalePostingInput): PostingLine[] {
  // اعتبارسنجی اتحاد حساب‌ها — سند ناسازگار هرگز به دفتر نمی‌رود
  if (input.netTotal !== input.subtotal + input.rounding) {
    throw new Error('Commission sale totals are inconsistent')
  }
  if (input.subtotal <= 0) throw new Error('Sale subtotal must be positive')
  if (supplierNetPayable(input) < 0) throw new Error('Deductions exceed the sale subtotal')

  const desc = `فروش حق‌العمل شماره ${input.number}`
  const lines: PostingLine[] = [
    // مشتری کل مبلغ را بدهکار می‌شود
    dr(key('receivable'), input.netTotal, input.customerId, desc),
    // فروشندهٔ بار (صاحب بار) کل فروش را بستانکار می‌شود
    cr(key('payable'), input.subtotal, input.supplierId, desc),
  ]
  if (input.commissionTotal > 0) {
    lines.push(
      dr(key('payable'), input.commissionTotal, input.supplierId, 'کارمزد حق‌العمل'),
      cr(key('income_commission'), input.commissionTotal, null, desc),
    )
  }
  if (input.laborTotal > 0) {
    lines.push(
      dr(key('payable'), input.laborTotal, input.supplierId, 'دستمزد کارگری'),
      cr(key('income_labor'), input.laborTotal, null, desc),
    )
  }
  if (input.expenseTotal > 0) {
    lines.push(
      dr(key('payable'), input.expenseTotal, input.supplierId, 'کرایه و مخارج'),
      cr(key('income_freight'), input.expenseTotal, null, desc),
    )
  }
  lines.push(...roundingLine(input.rounding))

  // پرداخت کرایه‌ها: هزینهٔ کرایه در مقابل صندوق/بانک/دسته‌چک (اثر خالص بر سود صفر است)
  for (const e of input.expenses) {
    if (e.amount <= 0) continue
    lines.push(dr(key('expense_freight'), e.amount, null, e.title))
    lines.push(...paymentLines(e.paymentMethod, e.accountId, e.amount, e.title, 'out'))
  }

  lines.push(...partnerLines(input.partners))
  lines.push(...cashSaleLines(input.netTotal, input.customerId, input.cashAccountId))
  assertBalanced(lines)
  return lines
}

/**
 * فروش نقدی: مشتری همان لحظه مبلغ را نقدی می‌پردازد — صندوق بدهکار، حساب مشتری بستانکار.
 * بدون این خطوط، فروش «نقد» مشتری را بدهکار نشان می‌داد تا تسویهٔ جداگانه ثبت شود.
 */
function cashSaleLines(netTotal: number, customerId: string, cashAccountId: string | null | undefined): PostingLine[] {
  if (!cashAccountId || netTotal <= 0) return []
  return [
    dr(acc(cashAccountId), netTotal, null, 'دریافت نقدی فروش'),
    cr(key('receivable'), netTotal, customerId, 'دریافت نقدی فروش'),
  ]
}

/* ────────────────────────── فروش عادی / سردخانه ────────────────────────── */

export type TradeSalePostingInput = {
  date: string
  number: number
  customerId: string
  subtotal: number
  rounding: number
  netTotal: number
  cogs: number
  fromStorage: boolean
  partners: readonly { partnerId: string; shareAmount: number }[]
  /** حساب صندوق فروش نقدی؛ اگر داده شود رسید نقد مشتری در همان سند ثبت می‌شود */
  cashAccountId?: string | null
}

export function tradeSalePosting(input: TradeSalePostingInput): PostingLine[] {
  if (input.netTotal !== input.subtotal + input.rounding) {
    throw new Error('Sale totals are inconsistent')
  }
  if (input.subtotal <= 0) throw new Error('Sale subtotal must be positive')
  if (input.cogs < 0) throw new Error('COGS cannot be negative')

  const desc = `${input.fromStorage ? 'فروش از سردخانه' : 'فروش'} شماره ${input.number}`
  const lines: PostingLine[] = [
    dr(key('receivable'), input.netTotal, input.customerId, desc),
    cr(key('income_sales'), input.subtotal, null, desc),
    ...roundingLine(input.rounding),
  ]
  if (input.cogs > 0) {
    lines.push(
      dr(key('cogs'), input.cogs, null, desc),
      cr(key(input.fromStorage ? 'inventory_storage' : 'inventory'), input.cogs, null, desc),
    )
  }
  lines.push(...partnerLines(input.partners))
  lines.push(...cashSaleLines(input.netTotal, input.customerId, input.cashAccountId))
  assertBalanced(lines)
  return lines
}

/* ────────────────────────── خرید ────────────────────────── */

export type PurchasePostingInput = {
  date: string
  number: number
  supplierId: string
  subtotal: number
  expenses: readonly ExpenseInput[]
  /** خرید به سردخانه: کرایه و مخارج به بهای تمام‌شدهٔ بار اضافه می‌شود */
  capitalizeExpenses: boolean
  partners: readonly { partnerId: string; shareAmount: number }[]
}

export function purchasePosting(input: PurchasePostingInput): PostingLine[] {
  if (input.subtotal <= 0) throw new Error('Purchase subtotal must be positive')
  const desc = `خرید شماره ${input.number}`
  const inventoryKey: SystemAccountKey = input.capitalizeExpenses ? 'inventory_storage' : 'inventory'
  const lines: PostingLine[] = [
    dr(key(inventoryKey), input.subtotal, null, desc),
    cr(key('payable'), input.subtotal, input.supplierId, desc),
  ]
  for (const e of input.expenses) {
    if (e.amount <= 0) continue
    // در خرید سردخانه، کرایه بخشی از بهای تمام‌شدهٔ بار است؛ در غیر این صورت هزینهٔ دوره
    lines.push(
      input.capitalizeExpenses
        ? dr(key('inventory_storage'), e.amount, null, e.title)
        : dr(key('expense_freight'), e.amount, null, e.title),
    )
    lines.push(...paymentLines(e.paymentMethod, e.accountId, e.amount, e.title, 'out'))
  }
  lines.push(...partnerLines(input.partners))
  assertBalanced(lines)
  return lines
}

/* ────────────────────────── دریافت و پرداخت ────────────────────────── */

export type SettlementPostingInput = {
  kind: 'receipt' | 'payment'
  partyId: string
  cashAmount: number
  chequeAmount: number
  transferAmount: number
  cashAccountId: string
  bankAccountId: string | null
  /** حساب طرف‌حساب: مشتری → receivable، فروشنده → payable، شریک → partner */
  partyAccountKey?: SystemAccountKey
}

export function settlementPosting(input: SettlementPostingInput): PostingLine[] {
  const total = input.cashAmount + input.chequeAmount + input.transferAmount
  if (total <= 0) throw new Error('Settlement amount must be positive')
  if (input.transferAmount > 0 && !input.bankAccountId) throw new Error('Bank account required')

  if (input.kind === 'receipt') {
    const lines: PostingLine[] = []
    if (input.cashAmount > 0) lines.push(dr(acc(input.cashAccountId), input.cashAmount, null, 'دریافت نقد'))
    if (input.chequeAmount > 0) lines.push(dr(key('cheques_in_hand'), input.chequeAmount, null, 'چک دریافتی'))
    if (input.transferAmount > 0) lines.push(dr(acc(input.bankAccountId!), input.transferAmount, null, 'واریز به بانک'))
    lines.push(cr(key(input.partyAccountKey ?? 'receivable'), total, input.partyId, 'دریافت از مشتری'))
    assertBalanced(lines)
    return lines
  }

  const lines: PostingLine[] = [dr(key(input.partyAccountKey ?? 'payable'), total, input.partyId, 'پرداخت به طرف‌حساب')]
  if (input.cashAmount > 0) lines.push(cr(acc(input.cashAccountId), input.cashAmount, null, 'پرداخت نقد'))
  if (input.chequeAmount > 0) lines.push(cr(key('cheques_payable'), input.chequeAmount, null, 'چک صادره'))
  if (input.transferAmount > 0) lines.push(cr(acc(input.bankAccountId!), input.transferAmount, null, 'پرداخت از بانک'))
  assertBalanced(lines)
  return lines
}

/* ────────────────────────── انتقال وجه ────────────────────────── */

export function transferPosting(input: { fromAccountId: string; toAccountId: string; amount: number }): PostingLine[] {
  if (input.fromAccountId === input.toAccountId) throw new Error('Source and destination must differ')
  if (input.amount <= 0) throw new Error('Transfer amount must be positive')
  const lines = [
    dr(acc(input.toAccountId), input.amount, null, 'انتقال وجه'),
    cr(acc(input.fromAccountId), input.amount, null, 'انتقال وجه'),
  ]
  assertBalanced(lines)
  return lines
}

/* ────────────────────────── چک ────────────────────────── */

export function chequeEventPosting(input: {
  direction: 'received' | 'issued'
  partyId: string
  amount: number
  from: string
  to: string
  bankAccountId: string | null
}): PostingLine[] {
  const { direction, partyId, amount, from, to } = input
  const bank = input.bankAccountId ? acc(input.bankAccountId) : key('bank')
  const memo = 'عملیات چک'
  let lines: PostingLine[]

  if (direction === 'received') {
    if (from === 'in_hand' && to === 'deposited') {
      lines = [dr(key('cheques_in_collection'), amount, null, memo), cr(key('cheques_in_hand'), amount, null, memo)]
    } else if (from === 'in_hand' && to === 'cashed') {
      lines = [dr(bank, amount, null, 'نقد کردن چک'), cr(key('cheques_in_hand'), amount, null, memo)]
    } else if (from === 'in_hand' && (to === 'returned' || to === 'bounced')) {
      lines = [
        dr(key('receivable'), amount, partyId, 'برگشت چک به مشتری'),
        cr(key('cheques_in_hand'), amount, null, memo),
      ]
    } else if (from === 'deposited' && to === 'cleared') {
      lines = [dr(bank, amount, null, 'وصول چک'), cr(key('cheques_in_collection'), amount, null, memo)]
    } else if (from === 'deposited' && to === 'bounced') {
      lines = [
        dr(key('receivable'), amount, partyId, 'چک برگشتی'),
        cr(key('cheques_in_collection'), amount, null, memo),
      ]
    } else {
      throw new Error(`Invalid received cheque transition: ${from} -> ${to}`)
    }
  } else {
    if (from === 'issued' && to === 'paid') {
      lines = [dr(key('cheques_payable'), amount, null, 'پرداخت چک'), cr(bank, amount, null, 'پرداخت چک')]
    } else if (from === 'issued' && to === 'canceled') {
      lines = [dr(key('cheques_payable'), amount, null, 'ابطال چک'), cr(key('payable'), amount, partyId, 'ابطال چک')]
    } else {
      throw new Error(`Invalid issued cheque transition: ${from} -> ${to}`)
    }
  }
  assertBalanced(lines)
  return lines
}

/* ────────────────────────── تسهیلات، رویداد نقدی، ماندهٔ اولیه ────────────────────────── */

export function loanPosting(input: { amount: number; accountId: string; lender: string }): PostingLine[] {
  if (input.amount <= 0) throw new Error('Loan amount must be positive')
  const lines = [
    dr(acc(input.accountId), input.amount, null, `دریافت تسهیلات ${input.lender}`),
    cr(key('loan'), input.amount, null, `تسهیلات ${input.lender}`),
  ]
  assertBalanced(lines)
  return lines
}

export function loanInstallmentPosting(input: {
  principal: number
  interest: number
  accountId: string
}): PostingLine[] {
  const total = input.principal + input.interest
  if (input.principal <= 0 || input.interest < 0) throw new Error('Invalid installment amounts')
  const lines: PostingLine[] = [dr(key('loan'), input.principal, null, 'بازپرداخت اصل تسهیلات')]
  if (input.interest > 0) lines.push(dr(key('expense_bank'), input.interest, null, 'سود تسهیلات'))
  lines.push(cr(acc(input.accountId), total, null, 'پرداخت قسط تسهیلات'))
  assertBalanced(lines)
  return lines
}

export function cashEntryPosting(input: {
  kind: 'bank_profit' | 'salary' | 'general_expense' | 'other_income'
  amount: number
  accountId: string
  partyId?: string | null
  title: string
}): PostingLine[] {
  if (input.amount <= 0) throw new Error('Amount must be positive')
  const money = acc(input.accountId)
  let lines: PostingLine[]
  switch (input.kind) {
    case 'bank_profit':
      lines = [dr(money, input.amount, null, input.title), cr(key('income_bank'), input.amount, null, input.title)]
      break
    case 'salary':
      lines = [
        dr(key('expense_salary'), input.amount, input.partyId ?? null, input.title),
        cr(money, input.amount, null, input.title),
      ]
      break
    case 'general_expense':
      lines = [dr(key('expense_general'), input.amount, null, input.title), cr(money, input.amount, null, input.title)]
      break
    case 'other_income':
      lines = [dr(money, input.amount, null, input.title), cr(key('income_other'), input.amount, null, input.title)]
      break
  }
  assertBalanced(lines)
  return lines
}

/** ماندهٔ اولیهٔ طرف‌حساب. علامت: مثبت = طرف‌حساب به ما بدهکار است */
export function openingBalancePosting(input: {
  partyId: string
  partyAccountKey: SystemAccountKey
  balance: number
}): PostingLine[] {
  if (input.balance === 0) return []
  const lines =
    input.balance > 0
      ? [
          dr(key(input.partyAccountKey), input.balance, input.partyId, 'ماندهٔ اولیه'),
          cr(key('equity'), input.balance, null, 'ماندهٔ اولیه'),
        ]
      : [
          dr(key('equity'), -input.balance, null, 'ماندهٔ اولیه'),
          cr(key(input.partyAccountKey), -input.balance, input.partyId, 'ماندهٔ اولیه'),
        ]
  assertBalanced(lines)
  return lines
}

/** خطوط معکوس برای ابطال سند */
export function reverseLines(lines: readonly PostingLine[]): PostingLine[] {
  return lines.map((l) => ({
    accountKey: l.accountKey,
    accountId: l.accountId,
    partyId: l.partyId ?? null,
    debit: l.credit ?? 0,
    credit: l.debit ?? 0,
    memo: l.memo ? `ابطال: ${l.memo}` : 'ابطال',
  }))
}

export type PostingMeta = { type: JournalType; date: string; description: string }

export function postingMeta(type: JournalType, date: string, description: string): PostingMeta {
  return { type, date, description }
}
