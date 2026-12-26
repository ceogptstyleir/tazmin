/**
 * طرح‌های اعتبارسنجی ورودی (Zod) — مرز امن بین کلاینت و سرور.
 * هر Server Action پیش از هر کاری ورودی را با این طرح‌ها می‌سنجد.
 */
import { z } from 'zod'
import { isValidISODate } from '@/lib/dates'
import { MAX_AMOUNT_RIAL, MAX_WEIGHT_G } from '@/lib/money'
import {
  accountTypes,
  cashEntryKinds,
  chequeStatuses,
  partyKinds,
  paymentMethods,
  productUnits,
  purchaseKinds,
  roles,
  roundingModes,
  saleKinds,
  saleModes,
  saleTypes,
  settlementKinds,
} from '@/lib/domain'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const idSchema = z.string().regex(UUID_RE, 'شناسه نامعتبر است')
export const isoDateSchema = z.string().refine(isValidISODate, 'تاریخ نامعتبر است')
export const amountSchema = z.number().int().min(0).max(MAX_AMOUNT_RIAL)
export const positiveAmountSchema = amountSchema.refine((v) => v > 0, 'مبلغ باید بزرگ‌تر از صفر باشد')
export const weightSchema = z.number().int().min(0).max(MAX_WEIGHT_G)
export const bpsSchema = z.number().int().min(0).max(10_000)
const text = (max: number) => z.string().trim().max(max)

/* ────────────────────────── طرف‌حساب و کالا ────────────────────────── */

export const partyInputSchema = z.object({
  kind: z.enum(partyKinds),
  name: z.string().trim().min(2, 'نام حداقل ۲ کاراکتر است').max(255),
  phone: text(32).optional().default(''),
  nationalId: text(32).optional().default(''),
  address: text(500).optional().default(''),
  note: text(500).optional().default(''),
  openingBalance: z.number().int().min(-MAX_AMOUNT_RIAL).max(MAX_AMOUNT_RIAL).optional().default(0),
})
export type PartyInput = z.infer<typeof partyInputSchema>

export const productInputSchema = z.object({
  name: z.string().trim().min(2, 'نام کالا حداقل ۲ کاراکتر است').max(255),
  unit: z.enum(productUnits),
  defaultCommissionBps: bpsSchema.default(0),
  defaultLaborPerKg: amountSchema.default(0),
})
export type ProductInput = z.infer<typeof productInputSchema>

/* ────────────────────────── اقلام و مخارج اسناد ────────────────────────── */

export const chequeInputSchema = z.object({
  chequeNo: z.string().trim().min(1, 'شمارهٔ چک الزامی است').max(32),
  bankName: z.string().trim().min(1, 'نام بانک الزامی است').max(128),
  bankAccount: text(64).optional().default(''),
  dueDate: isoDateSchema,
})
export type ChequeInput = z.infer<typeof chequeInputSchema>

export const expenseSchema = z
  .object({
    title: z.string().trim().min(1, 'عنوان هزینه الزامی است').max(255),
    amount: positiveAmountSchema,
    expenseDate: isoDateSchema,
    paymentMethod: z.enum(paymentMethods),
    accountId: idSchema.nullable().optional(),
    cheque: chequeInputSchema.nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.paymentMethod === 'cheque' && !val.cheque) {
      ctx.addIssue({ code: 'custom', message: 'اطلاعات چک برای پرداخت با دسته‌چک الزامی است', path: ['cheque'] })
    }
    if (val.paymentMethod === 'bank' && !val.accountId) {
      ctx.addIssue({ code: 'custom', message: 'حساب بانکی را انتخاب کنید', path: ['accountId'] })
    }
  })
export type ExpenseInputValidated = z.infer<typeof expenseSchema>

export const partnerShareSchema = z.object({
  partnerId: idSchema,
  shareBps: bpsSchema.refine((v) => v > 0, 'سهم شریک باید مثبت باشد'),
})

export const saleItemSchema = z
  .object({
    productId: idSchema.nullable().optional(),
    description: z.string().trim().min(1, 'شرح کالا الزامی است').max(255),
    count: z.number().int().min(0).max(1_000_000),
    grossWeightG: weightSchema,
    tareWeightG: weightSchema,
    netWeightG: weightSchema,
    unitPrice: amountSchema,
    commissionBps: bpsSchema,
    laborAmount: amountSchema,
  })
  .superRefine((item, ctx) => {
    if (item.grossWeightG > 0) {
      if (item.tareWeightG > item.grossWeightG) {
        ctx.addIssue({ code: 'custom', message: 'وزن ظرف نمی‌تواند از وزن با ظرف بیشتر باشد', path: ['tareWeightG'] })
      } else if (item.netWeightG !== item.grossWeightG - item.tareWeightG) {
        ctx.addIssue({ code: 'custom', message: 'وزن خالص باید برابر وزن با ظرف منهای وزن ظرف باشد', path: ['netWeightG'] })
      }
    }
  })
export type SaleItemInput = z.infer<typeof saleItemSchema>

export const purchaseItemSchema = z
  .object({
    productId: idSchema.nullable().optional(),
    description: z.string().trim().min(1, 'شرح کالا الزامی است').max(255),
    count: z.number().int().min(0).max(1_000_000),
    grossWeightG: weightSchema,
    tareWeightG: weightSchema,
    netWeightG: weightSchema,
    unitPrice: amountSchema,
  })
  .superRefine((item, ctx) => {
    if (item.grossWeightG > 0 && item.netWeightG !== item.grossWeightG - item.tareWeightG) {
      ctx.addIssue({ code: 'custom', message: 'وزن خالص باید برابر وزن با ظرف منهای وزن ظرف باشد', path: ['netWeightG'] })
    }
  })
export type PurchaseItemInput = z.infer<typeof purchaseItemSchema>

/* ────────────────────────── فروش ────────────────────────── */

const baseSale = {
  customerId: idSchema,
  date: isoDateSchema,
  saleType: z.enum(saleTypes),
  mode: z.enum(saleModes),
  partners: z.array(partnerShareSchema).max(20).default([]),
  notes: text(1000).optional().default(''),
}

export const commissionSaleSchema = z.object({
  ...baseSale,
  kind: z.literal('commission'),
  supplierId: idSchema,
  items: z.array(saleItemSchema).min(1, 'حداقل یک ردیف بار لازم است').max(200),
  expenses: z.array(expenseSchema).max(100).default([]),
})

export const tradeSaleSchema = z.object({
  ...baseSale,
  kind: z.literal('trade'),
  items: z.array(saleItemSchema).min(1, 'حداقل یک ردیف بار لازم است').max(200),
  /** بهای تمام‌شدهٔ کل بار فروش‌رفته (اختیاری — برای محاسبهٔ سود) */
  costTotal: amountSchema.default(0),
})

export const storageSaleSchema = z.object({
  ...baseSale,
  kind: z.literal('storage'),
  lotId: idSchema,
  items: z.array(saleItemSchema).min(1, 'حداقل یک ردیف بار لازم است').max(200),
})

export const createSaleSchema = z.discriminatedUnion('kind', [
  commissionSaleSchema,
  tradeSaleSchema,
  storageSaleSchema,
])
export type CreateSaleInput = z.infer<typeof createSaleSchema>

/* ────────────────────────── خرید ────────────────────────── */

export const createPurchaseSchema = z
  .object({
    kind: z.enum(purchaseKinds),
    supplierId: idSchema,
    date: isoDateSchema,
    items: z.array(purchaseItemSchema).min(1, 'حداقل یک ردیف بار لازم است').max(200),
    expenses: z.array(expenseSchema).max(100).default([]),
    partners: z.array(partnerShareSchema).max(20).default([]),
    notes: text(1000).optional().default(''),
    /** برای خرید به سردخانه: نام ماشین/بار و نام کالا */
    lotTitle: text(255).optional().default(''),
    productName: text(255).optional().default(''),
  })
  .superRefine((val, ctx) => {
    if (val.kind === 'storage') {
      if (val.lotTitle.trim().length < 2) {
        ctx.addIssue({ code: 'custom', message: 'نام ماشین / بار برای سردخانه الزامی است', path: ['lotTitle'] })
      }
      const totalNet = val.items.reduce((s, i) => s + i.netWeightG, 0)
      if (totalNet <= 0) {
        ctx.addIssue({ code: 'custom', message: 'وزن خالص بار سردخانه باید بزرگ‌تر از صفر باشد', path: ['items'] })
      }
    }
  })
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>

/* ────────────────────────── دریافت و پرداخت ────────────────────────── */

export const createSettlementSchema = z
  .object({
    kind: z.enum(settlementKinds),
    partyId: idSchema,
    date: isoDateSchema,
    cashAmount: amountSchema.default(0),
    chequeAmount: amountSchema.default(0),
    transferAmount: amountSchema.default(0),
    /** حساب بانکی برای انتقال/کارتخوان */
    accountId: idSchema.nullable().optional(),
    cheque: chequeInputSchema.nullable().optional(),
    description: text(500).optional().default(''),
  })
  .superRefine((val, ctx) => {
    const total = val.cashAmount + val.chequeAmount + val.transferAmount
    if (total <= 0) ctx.addIssue({ code: 'custom', message: 'مبلغ دریافت/پرداخت باید بزرگ‌تر از صفر باشد', path: ['cashAmount'] })
    if (val.chequeAmount > 0 && !val.cheque) {
      ctx.addIssue({ code: 'custom', message: 'اطلاعات چک الزامی است', path: ['cheque'] })
    }
    if (val.transferAmount > 0 && !val.accountId) {
      ctx.addIssue({ code: 'custom', message: 'حساب بانکی را انتخاب کنید', path: ['accountId'] })
    }
  })
export type CreateSettlementInput = z.infer<typeof createSettlementSchema>

export const createTransferSchema = z.object({
  date: isoDateSchema,
  fromAccountId: idSchema,
  toAccountId: idSchema,
  amount: positiveAmountSchema,
  description: text(500).optional().default(''),
})

export const createCashEntrySchema = z.object({
  kind: z.enum(cashEntryKinds),
  title: z.string().trim().min(2, 'عنوان الزامی است').max(255),
  amount: positiveAmountSchema,
  date: isoDateSchema,
  accountId: idSchema,
  partyId: idSchema.nullable().optional(),
  description: text(500).optional().default(''),
})

export const createLoanSchema = z.object({
  title: z.string().trim().min(2, 'عنوان تسهیلات الزامی است').max(255),
  lender: z.string().trim().min(2, 'نام بانک/وام‌دهنده الزامی است').max(255),
  principal: positiveAmountSchema,
  installmentCount: z.number().int().min(1).max(120),
  interestTotal: amountSchema.default(0),
  accountId: idSchema,
  date: isoDateSchema,
  firstDueDate: isoDateSchema,
  description: text(500).optional().default(''),
})

export const payInstallmentSchema = z.object({
  date: isoDateSchema,
  amount: positiveAmountSchema,
})

export const chequeActionSchema = z.object({
  toStatus: z.enum(chequeStatuses),
  date: isoDateSchema,
  accountId: idSchema.nullable().optional(),
  note: text(255).optional().default(''),
})

/* ────────────────────────── مجموعه، کاربران، حساب‌ها ────────────────────────── */

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'ایمیل نامعتبر است')

export const registerOrgSchema = z.object({
  name: z.string().trim().min(2, 'نام و نام خانوادگی الزامی است').max(255),
  email: emailSchema,
  password: z
    .string()
    .min(10, 'رمز عبور حداقل ۱۰ کاراکتر است')
    .max(128)
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'رمز عبور باید شامل حرف و عدد باشد'),
  orgName: z.string().trim().min(2, 'نام مجموعه الزامی است').max(255),
})

export const orgSettingsSchema = z.object({
  name: z.string().trim().min(2, 'نام مجموعه الزامی است').max(255),
  phone: text(32).optional().default(''),
  address: text(500).optional().default(''),
  rounding: z.enum(roundingModes),
  printFooter: text(255).optional().default(''),
})

export const createMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(roles),
})

export const updateMemberSchema = z.object({
  membershipId: idSchema,
  role: z.enum(roles),
  isActive: z.boolean(),
})

export const createMoneyAccountSchema = z.object({
  name: z.string().trim().min(2, 'نام حساب الزامی است').max(128),
  subtype: z.enum(['cash', 'bank']),
})

export const listFilterSchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: text(100).optional(),
})

export { accountTypes, saleKinds }
