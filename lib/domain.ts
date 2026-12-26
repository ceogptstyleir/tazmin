/**
 * دامنهٔ مشترک (کلاینت و سرور) — انواع، برچسب‌ها و قواعد خالص کسب‌وکار.
 * هیچ وابستگی به دیتابیس یا Next.js ندارد تا در تست‌ها و کامپوننت‌ها قابل استفاده باشد.
 */

export const partyKinds = ['customer', 'supplier', 'partner', 'employee', 'other'] as const
export type PartyKind = (typeof partyKinds)[number]

export const partyKindLabels: Record<PartyKind, string> = {
  customer: 'مشتری',
  supplier: 'فروشنده / بارفرست',
  partner: 'شریک',
  employee: 'کارمند / کارگر',
  other: 'سایر',
}

export const productUnits = ['kg', 'box', 'crate', 'count'] as const
export type ProductUnit = (typeof productUnits)[number]

export const productUnitLabels: Record<ProductUnit, string> = {
  kg: 'کیلوگرم',
  box: 'جعبه',
  crate: 'کارتن / ظرف',
  count: 'عدد',
}

/** حالت‌های انتخاب نحوهٔ فروش (۴ حالت نرم‌افزار تضمین) */
export const saleModes = ['count', 'net_weight', 'count_net_weight', 'container_gross_net'] as const
export type SaleMode = (typeof saleModes)[number]

export const saleModeLabels: Record<SaleMode, string> = {
  count: 'تعداد',
  net_weight: 'وزن خالص',
  count_net_weight: 'تعداد و وزن خالص',
  container_gross_net: 'تعداد، ظرف، وزن با ظرف و وزن خالص',
}

export const saleKinds = ['commission', 'trade', 'storage'] as const
export type SaleKind = (typeof saleKinds)[number]

export const saleKindLabels: Record<SaleKind, string> = {
  commission: 'فروش حق‌العمل',
  trade: 'فروش (خرید و فروش)',
  storage: 'فروش از سردخانه',
}

export const purchaseKinds = ['trade', 'storage'] as const
export type PurchaseKind = (typeof purchaseKinds)[number]

export const purchaseKindLabels: Record<PurchaseKind, string> = {
  trade: 'خرید (خرید و فروش)',
  storage: 'خرید به سردخانه',
}

export const saleTypes = ['cash', 'credit'] as const
export type SaleType = (typeof saleTypes)[number]

export const saleTypeLabels: Record<SaleType, string> = {
  cash: 'نقد',
  credit: 'نسیه',
}

export const paymentMethods = ['cash', 'bank', 'cheque'] as const
export type PaymentMethod = (typeof paymentMethods)[number]

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: 'نقد (صندوق)',
  bank: 'کارت به کارت / بانک',
  cheque: 'دسته‌چک',
}

export const settlementKinds = ['receipt', 'payment'] as const
export type SettlementKind = (typeof settlementKinds)[number]

export const settlementKindLabels: Record<SettlementKind, string> = {
  receipt: 'دریافت',
  payment: 'پرداخت',
}

export const chequeDirections = ['received', 'issued'] as const
export type ChequeDirection = (typeof chequeDirections)[number]

export const chequeDirectionLabels: Record<ChequeDirection, string> = {
  received: 'چک دریافتی',
  issued: 'چک پرداختی',
}

export const chequeStatuses = [
  'in_hand',
  'deposited',
  'cleared',
  'bounced',
  'returned',
  'cashed',
  'issued',
  'paid',
  'canceled',
] as const
export type ChequeStatus = (typeof chequeStatuses)[number]

export const chequeStatusLabels: Record<ChequeStatus, string> = {
  in_hand: 'نزد صندوق',
  deposited: 'در جریان وصول',
  cleared: 'وصول‌شده',
  bounced: 'برگشتی',
  returned: 'برگشت به مشتری',
  cashed: 'نقد شده',
  issued: 'صادرشده (پرداختنی)',
  paid: 'پرداخت‌شده',
  canceled: 'ابطال‌شده',
}

/** انتقال‌های مجاز چک — منبع حقیقت برای وضعیت چک */
export const chequeTransitions: Record<ChequeStatus, readonly ChequeStatus[]> = {
  in_hand: ['deposited', 'cashed', 'returned', 'bounced'],
  deposited: ['cleared', 'bounced'],
  cleared: [],
  bounced: [],
  returned: [],
  cashed: [],
  issued: ['paid', 'canceled'],
  paid: [],
  canceled: [],
}

export const cashEntryKinds = ['bank_profit', 'salary', 'general_expense', 'other_income'] as const
export type CashEntryKind = (typeof cashEntryKinds)[number]

export const cashEntryKindLabels: Record<CashEntryKind, string> = {
  bank_profit: 'سود بانکی',
  salary: 'حقوق و دستمزد',
  general_expense: 'هزینهٔ عمومی',
  other_income: 'درآمد متفرقه',
}

export const journalTypes = [
  'opening',
  'sale',
  'purchase',
  'storage_sale',
  'receipt',
  'payment',
  'transfer',
  'cheque',
  'loan',
  'loan_payment',
  'cash_entry',
  'profit_share',
  'reversal',
] as const
export type JournalType = (typeof journalTypes)[number]

export const accountTypes = ['asset', 'liability', 'equity', 'income', 'expense'] as const
export type AccountType = (typeof accountTypes)[number]

export const roundingModes = ['none', 'nearest_1000', 'nearest_10000'] as const
export type RoundingMode = (typeof roundingModes)[number]

export const roundingModeLabels: Record<RoundingMode, string> = {
  none: 'بدون رُند',
  nearest_1000: 'رُند به نزدیک‌ترین ۱٬۰۰۰ ریال',
  nearest_10000: 'رُند به نزدیک‌ترین ۱۰٬۰۰۰ ریال',
}

export type OrgSettings = {
  rounding: RoundingMode
  printFooter: string
  /** قفل دورهٔ مالی: اسناد با تاریخ ≤ این مقدار (ISO) دیگر ثبت/ابطال نمی‌شوند. undefined = بدون قفل */
  closedBefore?: string
}

export const defaultOrgSettings: OrgSettings = {
  rounding: 'none',
  printFooter: '',
}

/** وضعیت اسناد مالی قابل ابطال (فروش، خرید، دریافت/پرداخت، انتقال، رویداد نقدی) */
export const docStatuses = ['posted', 'void'] as const
export type DocStatus = (typeof docStatuses)[number]

export const docStatusLabels: Record<DocStatus, string> = {
  posted: 'معتبر',
  void: 'ابطال‌شده',
}

export const loanStatuses = ['active', 'settled', 'void'] as const
export type LoanStatus = (typeof loanStatuses)[number]

export const loanStatusLabels: Record<LoanStatus, string> = {
  active: 'در جریان',
  settled: 'تسویه‌شده',
  void: 'ابطال‌شده',
}

export const installmentStatuses = ['pending', 'paid', 'void'] as const
export type InstallmentStatus = (typeof installmentStatuses)[number]

/** نقش‌ها و دسترسی‌ها */
export const roles = ['owner', 'admin', 'accountant', 'cashier', 'seller', 'viewer'] as const
export type Role = (typeof roles)[number]
/** نقش‌هایی که با دعوت یا افزودن عضو قابل واگذاری‌اند (مالک فقط از طریق انتقال مالکیت) */
export const invitableRoles = ['admin', 'accountant', 'cashier', 'seller', 'viewer'] as const
export type InvitableRole = (typeof invitableRoles)[number]

export const roleLabels: Record<Role, string> = {
  owner: 'مالک',
  admin: 'مدیر',
  accountant: 'حسابدار',
  cashier: 'صندوق‌دار',
  seller: 'فروشنده',
  viewer: 'فقط مشاهده',
}

export const permissions = [
  'sales.view',
  'sales.create',
  'sales.void',
  'sales.share',
  'costs.manage',
  'purchases.view',
  'purchases.create',
  'purchases.void',
  'storage.view',
  'storage.create',
  'finance.view',
  'finance.create',
  'finance.void',
  'cheques.manage',
  'parties.view',
  'parties.manage',
  'products.view',
  'products.manage',
  'reports.view',
  'users.manage',
  'settings.manage',
  'audit.view',
] as const
export type Permission = (typeof permissions)[number]

export const permissionLabels: Record<Permission, string> = {
  'sales.view': 'مشاهدهٔ فروش‌ها',
  'sales.create': 'ثبت فروش',
  'sales.void': 'ابطال سند فروش',
  'sales.share': 'ساخت و لغو لینک اشتراک صافی',
  'costs.manage': 'ثبت و مشاهدهٔ بهای تمام‌شده',
  'purchases.view': 'مشاهدهٔ خریدها',
  'purchases.create': 'ثبت خرید',
  'purchases.void': 'ابطال سند خرید',
  'storage.view': 'مشاهدهٔ سردخانه',
  'storage.create': 'ثبت بار سردخانه',
  'finance.view': 'مشاهدهٔ دریافت و پرداخت',
  'finance.create': 'ثبت دریافت و پرداخت',
  'finance.void': 'ابطال اسناد مالی',
  'cheques.manage': 'مدیریت چک‌ها',
  'parties.view': 'مشاهدهٔ طرف‌حساب‌ها',
  'parties.manage': 'مدیریت طرف‌حساب‌ها',
  'products.view': 'مشاهدهٔ کالاها',
  'products.manage': 'مدیریت کالاها',
  'reports.view': 'مشاهدهٔ گزارش‌ها',
  'users.manage': 'مدیریت کاربران و نقش‌ها',
  'settings.manage': 'تنظیمات مجموعه',
  'audit.view': 'مشاهدهٔ رویدادنگار',
}

const ALL: readonly Permission[] = permissions

export const rolePermissions: Record<Role, readonly Permission[]> = {
  owner: ALL,
  admin: ALL,
  accountant: ALL.filter(
    (p) => p !== 'users.manage' && p !== 'settings.manage' && p !== 'sales.void' && p !== 'purchases.void',
  ),
  cashier: [
    'sales.view',
    'sales.create',
    'sales.share',
    'finance.view',
    'finance.create',
    'cheques.manage',
    'parties.view',
    'parties.manage',
    'products.view',
    'reports.view',
  ],
  seller: ['sales.view', 'sales.create', 'parties.view', 'products.view'],
  viewer: [
    'sales.view',
    'purchases.view',
    'storage.view',
    'finance.view',
    'parties.view',
    'products.view',
    'reports.view',
  ],
}

export function permissionsForRole(role: Role): readonly Permission[] {
  return rolePermissions[role] ?? []
}

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return permissionsForRole(role).includes(permission)
}

/**
 * قاعدهٔ واحدِ نمایش دادهٔ مالی در صفحه‌ها (کنار ماتریس نقش‌ها تا یکجا دیده شود).
 * این داده‌ها از مسیر «صفحهٔ عمومی» هم به نقشِ بدون مجوز نمی‌رسند:
 * - مانده و صورتحسابِ طرف‌حساب و سندِ دفتر کلِ هر سند، دادهٔ ماژول دریافت‌وپرداخت است → «finance.view»
 * - سند دفتر کلِ فروش خرید‌وفروش/سردخانه ردیف «بهای تمام‌شده» دارد → به‌علاوه «costs.manage»
 * - مبلغ سهم هر شریک از سود محاسبه می‌شود و سود را لو می‌دهد؛ فقط در فروش حق‌العمل‌کار
 *   (که درآمدش همان کارمزد و دستمزدِ درج‌شده روی خود سند است) یا با «costs.manage» دیده می‌شود.
 *   فرم فروش (components/sale-form.tsx) همین قاعده را با پرچم canManageCosts اعمال می‌کند.
 */
export function canSeePartyLedger(permissions: readonly Permission[]): boolean {
  return permissions.includes('finance.view')
}

export function canSeeSaleJournal(permissions: readonly Permission[], kind: SaleKind): boolean {
  return permissions.includes('finance.view') && (kind === 'commission' || permissions.includes('costs.manage'))
}

export function canSeePartnerAmounts(permissions: readonly Permission[], kind: SaleKind): boolean {
  return kind === 'commission' || permissions.includes('costs.manage')
}
