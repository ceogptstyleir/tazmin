/**
 * طرح‌های اعتبارسنجی ورودی (Zod) — مرز امن بین کلاینت و سرور.
 * هر Server Action پیش از هر کاری ورودی را با این طرح‌ها می‌سنجد.
 * شیءهای ناشناخته به‌صورت پیش‌فرض حذف می‌شوند (strip)، پس orgId/role از بدنهٔ درخواست عبور نمی‌کند.
 */
import { z } from 'zod'
import { isValidISODate } from '@/lib/dates'
import { MAX_AMOUNT_RIAL, MAX_WEIGHT_G } from '@/lib/money'
import {
  accountTypes,
  cashEntryKinds,
  chequeStatuses,
  invitableRoles,
  partyKinds,
  paymentMethods,
  productUnits,
  purchaseKinds,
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

/** توکن خام لینک دعوت/اشتراک (base64url) */
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/

/** شمارهٔ صفحه در پارامترهای آدرس (۱-محور) */
export const pageParamSchema = z.coerce.number().int().min(1).max(100_000).catch(1)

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

/** یک ردیف از دسته‌چک: مشخصات چک + مبلغ */
export const chequeRowSchema = chequeInputSchema.extend({ amount: positiveAmountSchema })
export type ChequeRowInput = z.infer<typeof chequeRowSchema>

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
        ctx.addIssue({
          code: 'custom',
          message: 'وزن خالص باید برابر وزن با ظرف منهای وزن ظرف باشد',
          path: ['netWeightG'],
        })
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
      ctx.addIssue({
        code: 'custom',
        message: 'وزن خالص باید برابر وزن با ظرف منهای وزن ظرف باشد',
        path: ['netWeightG'],
      })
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
  /** بهای تمام‌شدهٔ کل بار فروش‌رفته (اختیاری — فقط با مجوز costs.manage پذیرفته می‌شود) */
  costTotal: amountSchema.default(0),
})

export const storageSaleSchema = z.object({
  ...baseSale,
  kind: z.literal('storage'),
  lotId: idSchema,
  items: z.array(saleItemSchema).min(1, 'حداقل یک ردیف بار لازم است').max(200),
})

export const createSaleSchema = z.discriminatedUnion('kind', [commissionSaleSchema, tradeSaleSchema, storageSaleSchema])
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
    /** یک چک (روش پیشین) — وقتی «cheques» داده شود نادیده گرفته می‌شود */
    cheque: chequeInputSchema.nullable().optional(),
    /** دسته‌چک: تا ۱۲ چک که جمعشان باید برابر chequeAmount باشد */
    cheques: z.array(chequeRowSchema).max(12).optional(),
    description: text(500).optional().default(''),
  })
  .superRefine((val, ctx) => {
    const total = val.cashAmount + val.chequeAmount + val.transferAmount
    if (total <= 0)
      ctx.addIssue({ code: 'custom', message: 'مبلغ دریافت/پرداخت باید بزرگ‌تر از صفر باشد', path: ['cashAmount'] })
    const rows = val.cheques ?? []
    if (rows.length > 0) {
      const sum = rows.reduce((s, c) => s + c.amount, 0)
      if (sum !== val.chequeAmount) {
        ctx.addIssue({ code: 'custom', message: 'جمع مبالغ چک‌ها باید با مبلغ چک برابر باشد', path: ['cheques'] })
      }
    } else if (val.chequeAmount > 0 && !val.cheque) {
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

/** دلیل ابطال — برای همهٔ اسناد یکسان */
export const voidReasonSchema = z.string().trim().min(3, 'دلیل ابطال را بنویسید (حداقل ۳ کاراکتر)').max(255)
export const voidIdSchema = z.object({ id: idSchema, reason: voidReasonSchema })

/* ────────────────────────── مجموعه، کاربران، حساب‌ها ────────────────────────── */

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'ایمیل نامعتبر است')

/** سیاست رمز عبور: حداقل ۱۰ کاراکتر و شامل حرف و عدد */
export const passwordSchema = z
  .string()
  .min(10, 'رمز عبور حداقل ۱۰ کاراکتر است')
  .max(128)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'رمز عبور باید شامل حرف و عدد باشد')

export const registerOrgSchema = z
  .object({
    name: z.string().trim().min(2, 'نام و نام خانوادگی الزامی است').max(255),
    email: emailSchema,
    password: passwordSchema,
    /**
     * نام مجموعه — با لینک دعوت لازم نیست. فرمِ حالت دعوت این فیلد را ندارد و فرم‌ها ممکن است
     * فیلد خالی را به‌صورت رشتهٔ خالی بفرستند؛ رشتهٔ خالی مثل «واردنشده» رفتار می‌کند.
     */
    orgName: z
      .string()
      .trim()
      .min(2, 'نام مجموعه الزامی است')
      .max(255)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    invite: z.string().regex(TOKEN_RE, 'لینک دعوت نامعتبر است').optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.invite && !val.orgName) {
      ctx.addIssue({ code: 'custom', message: 'نام مجموعه الزامی است', path: ['orgName'] })
    }
  })

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'رمز عبور را وارد کنید').max(128),
})

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'رمز فعلی را وارد کنید').max(128),
    newPassword: passwordSchema,
  })
  .refine((val) => val.currentPassword !== val.newPassword, {
    message: 'رمز جدید باید با رمز فعلی متفاوت باشد',
    path: ['newPassword'],
  })

export const acceptInviteSchema = z.object({ token: z.string().regex(TOKEN_RE, 'لینک دعوت نامعتبر است') })

export const orgSettingsSchema = z.object({
  name: z.string().trim().min(2, 'نام مجموعه الزامی است').max(255),
  phone: text(32).optional().default(''),
  address: text(500).optional().default(''),
  rounding: z.enum(roundingModes),
  printFooter: text(255).optional().default(''),
})

/** قفل دورهٔ مالی: null = برداشتن قفل */
export const periodLockSchema = z.object({ closedBefore: isoDateSchema.nullable() })

export const inviteMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(invitableRoles, 'نقش نامعتبر است'),
})

export const updateMemberSchema = z.object({
  membershipId: idSchema,
  role: z.enum(invitableRoles, 'نقش نامعتبر است'),
  isActive: z.boolean(),
})

export const transferOwnershipSchema = z.object({ membershipId: idSchema })

export const createMoneyAccountSchema = z.object({
  name: z.string().trim().min(2, 'نام حساب الزامی است').max(128),
  subtype: z.enum(['cash', 'bank']),
})

export const switchOrgSchema = z.object({ orgId: idSchema })

/** ساخت مجموعهٔ جدید توسط کاربر واردشده (بدون ثبت‌نام مجدد) */
export const newOrgSchema = z.object({
  orgName: z.string().trim().min(2, 'نام مجموعه الزامی است').max(255),
})

/** شناسهٔ نشست (ردیف دیتابیس؛ رشتهٔ تصادفی Better Auth، نه UUID) — توکن هرگز از کلاینت پذیرفته نمی‌شود */
export const revokeSessionSchema = z.object({
  sessionId: z
    .string()
    .min(16)
    .max(64)
    .regex(/^[A-Za-z0-9]+$/, 'شناسهٔ نشست نامعتبر است'),
})

export const listFilterSchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: text(100).optional(),
})

export { accountTypes, saleKinds, TOKEN_RE }
