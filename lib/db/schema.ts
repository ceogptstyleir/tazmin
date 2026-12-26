/**
 * اسکیمای دیتابیس — MySQL 8 / Drizzle ORM
 *
 * قواعد ثابت معماری:
 * 1) هر جدول کسب‌وکار `orgId` دارد؛ همهٔ کوئری‌ها با orgId سشن فیلتر می‌شوند (چند-مستأجری).
 * 2) پول همیشه «ریال» و عدد صحیح (bigint) است؛ وزن همیشه «گرم» (عدد صحیح). هیچ float ای نداریم.
 * 3) سند مالی هرگز حذف نمی‌شود؛ ابطال = سند معکوس در دفتر کل.
 * 4) دفاتر دوطرفه: هر رویداد مالی یک journalEntry با خطوطی دارد که جمع بدهکار = جمع بستانکار.
 */
import {
  mysqlTable,
  varchar,
  text,
  timestamp,
  boolean,
  int,
  bigint,
  json,
  date,
  uniqueIndex,
  index,
  primaryKey,
  mysqlEnum,
  check,
  type AnyMySqlColumn,
} from 'drizzle-orm/mysql-core'
import { sql } from 'drizzle-orm'
import {
  accountTypes,
  cashEntryKinds,
  chequeDirections,
  chequeStatuses,
  docStatuses,
  installmentStatuses,
  invitableRoles,
  journalTypes,
  loanStatuses,
  partyKinds,
  paymentMethods,
  productUnits,
  purchaseKinds,
  roles,
  saleKinds,
  saleModes,
  saleTypes,
  settlementKinds,
  type DocStatus,
  type InstallmentStatus,
  type InvitableRole,
  type LoanStatus,
  type OrgSettings,
  type Role,
} from '@/lib/domain'

const id = (name: string) => varchar(name, { length: 36 })
/** مبلغ ریالی — حداکثر ۹۰۰ تریلیون تومان، بسیار کمتر از MAX_SAFE_INTEGER */
const money = (name: string) => bigint(name, { mode: 'number' })
const grams = (name: string) => bigint(name, { mode: 'number' })

/* ────────────────────────── احراز هویت (Better Auth) ────────────────────────── */

export const user = mysqlTable('user', {
  id: id('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  emailVerified: boolean('emailVerified').notNull().default(false),
  image: text('image'),
  role: varchar('role', { length: 16 }).notNull().default('user'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const session = mysqlTable(
  'session',
  {
    id: id('id').primaryKey(),
    expiresAt: timestamp('expiresAt').notNull(),
    token: varchar('token', { length: 255 }).notNull().unique(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
    ipAddress: varchar('ipAddress', { length: 64 }),
    userAgent: text('userAgent'),
    userId: id('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('session_user_idx').on(t.userId)],
)

export const account = mysqlTable(
  'account',
  {
    id: id('id').primaryKey(),
    accountId: varchar('accountId', { length: 255 }).notNull(),
    providerId: varchar('providerId', { length: 64 }).notNull(),
    userId: id('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: timestamp('accessTokenExpiresAt'),
    refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (t) => [index('account_user_idx').on(t.userId)],
)

export const verification = mysqlTable('verification', {
  id: id('id').primaryKey(),
  identifier: varchar('identifier', { length: 255 }).notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expiresAt').notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

/* ────────────────────────── مستأجر، عضویت و امنیت ────────────────────────── */

export const organizations = mysqlTable('organizations', {
  id: id('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  phone: varchar('phone', { length: 32 }),
  address: text('address'),
  /** تنظیمات مجموعه: رُند کردن، پانویس چاپ و ... */
  settings: json('settings').$type<OrgSettings>().notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const memberships = mysqlTable(
  'memberships',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: id('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: mysqlEnum('role', roles).$type<Role>().notNull().default('seller'),
    isActive: boolean('isActive').notNull().default(true),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('memberships_org_user_unique').on(t.orgId, t.userId), index('memberships_user_idx').on(t.userId)],
)

/**
 * دعوت کاربر به مجموعه. فقط هش SHA-256 توکن ذخیره می‌شود؛ کاربر با لینک
 * `/register?invite=<token>` ثبت‌نام (یا پذیرش دعوت) می‌کند.
 */
export const invitations = mysqlTable(
  'invitations',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 255 }).notNull(),
    role: mysqlEnum('role', invitableRoles).$type<InvitableRole>().notNull(),
    tokenHash: varchar('tokenHash', { length: 64 }).notNull().unique(),
    invitedBy: id('invitedBy'),
    expiresAt: timestamp('expiresAt').notNull(),
    acceptedAt: timestamp('acceptedAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [index('invitations_org_email_idx').on(t.orgId, t.email)],
)

export const auditLogs = mysqlTable(
  'audit_logs',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId').notNull(),
    userId: id('userId'),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entityType', { length: 32 }).notNull(),
    entityId: varchar('entityId', { length: 36 }),
    summary: varchar('summary', { length: 500 }).notNull(),
    meta: json('meta'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [index('audit_org_created_idx').on(t.orgId, t.createdAt)],
)

/** شمارندهٔ شمارهٔ اسناد — افزایش اتمیک در تراکنش (INSERT … ON DUPLICATE KEY UPDATE) */
export const docCounters = mysqlTable(
  'doc_counters',
  {
    orgId: id('orgId').notNull(),
    kind: varchar('kind', { length: 24 }).notNull(),
    year: int('year').notNull(),
    nextNumber: int('nextNumber').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.kind, t.year] })],
)

/* ────────────────────────── طرف‌حساب‌ها و کالاها ────────────────────────── */

export const parties = mysqlTable(
  'parties',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: mysqlEnum('kind', partyKinds).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 32 }),
    nationalId: varchar('nationalId', { length: 32 }),
    address: text('address'),
    note: text('note'),
    /** ماندهٔ اولیه (ریال، علامت‌دار): مشتری مثبت = بدهکار به ما */
    openingBalance: money('openingBalance').notNull().default(0),
    isActive: boolean('isActive').notNull().default(true),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (t) => [index('parties_org_kind_name_idx').on(t.orgId, t.kind, t.name)],
)

export const products = mysqlTable(
  'products',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    unit: mysqlEnum('unit', productUnits).notNull().default('kg'),
    /** کارمزد پیش‌فرض حق‌العمل بر حسب «پایه‌واحد»: ۵٪ = ۵۰۰ */
    defaultCommissionBps: int('defaultCommissionBps', { unsigned: true }).notNull().default(0),
    /** دستمزد کارگری پیش‌فرض به ازای هر کیلوگرم (ریال) */
    defaultLaborPerKg: money('defaultLaborPerKg').notNull().default(0),
    isActive: boolean('isActive').notNull().default(true),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('products_org_name_unique').on(t.orgId, t.name)],
)

/* ────────────────────────── دفتر کل (حسابداری دوطرفه) ────────────────────────── */

/**
 * حساب‌ها: هم حساب‌های دفتر کل (مشتریان، فروشندگان، درآمد، هزینه، ...)
 * و هم صندوق/بانک‌های واقعی (isMoney=true) که در دریافت/پرداخت انتخاب می‌شوند.
 */
export const accounts = mysqlTable(
  'accounts',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 16 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    type: mysqlEnum('type', accountTypes).notNull(),
    /** نقش حساب در سیستم: cash, bank, receivable, payable, partner, ... */
    subtype: varchar('subtype', { length: 32 }).notNull(),
    isMoney: boolean('isMoney').notNull().default(false),
    isSystem: boolean('isSystem').notNull().default(false),
    isActive: boolean('isActive').notNull().default(true),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('accounts_org_code_unique').on(t.orgId, t.code),
    index('accounts_org_subtype_idx').on(t.orgId, t.subtype),
  ],
)

export const journalEntries = mysqlTable(
  'journal_entries',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    number: int('number').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    type: mysqlEnum('type', journalTypes).notNull(),
    refType: varchar('refType', { length: 24 }),
    refId: varchar('refId', { length: 36 }),
    description: varchar('description', { length: 500 }).notNull(),
    /** اگر این سند، معکوس سند دیگری باشد */
    reversesId: varchar('reversesId', { length: 36 }),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('journal_entries_org_number_unique').on(t.orgId, t.number),
    index('journal_entries_org_date_idx').on(t.orgId, t.date),
    index('journal_entries_org_ref_idx').on(t.orgId, t.refType, t.refId),
  ],
)

export const journalLines = mysqlTable(
  'journal_lines',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    entryId: id('entryId')
      .notNull()
      .references(() => journalEntries.id, { onDelete: 'cascade' }),
    accountId: id('accountId')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    partyId: id('partyId').references(() => parties.id, { onDelete: 'restrict' }),
    debit: money('debit').notNull().default(0),
    credit: money('credit').notNull().default(0),
    memo: varchar('memo', { length: 255 }),
  },
  (t) => [
    index('journal_lines_entry_idx').on(t.entryId),
    index('journal_lines_org_account_idx').on(t.orgId, t.accountId),
    index('journal_lines_org_party_idx').on(t.orgId, t.partyId),
    check('journal_lines_debit_nonneg', sql`${t.debit} >= 0`),
    check('journal_lines_credit_nonneg', sql`${t.credit} >= 0`),
    check('journal_lines_one_side', sql`${t.debit} = 0 OR ${t.credit} = 0`),
    check('journal_lines_positive', sql`${t.debit} + ${t.credit} > 0`),
  ],
)

/* ────────────────────────── خرید (خرید و فروش / سردخانه) ────────────────────────── */

export const purchases = mysqlTable(
  'purchases',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    number: int('number').notNull(),
    kind: mysqlEnum('kind', purchaseKinds).notNull().default('trade'),
    supplierId: id('supplierId')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    date: date('date', { mode: 'string' }).notNull(),
    subtotal: money('subtotal').notNull().default(0),
    expenseTotal: money('expenseTotal').notNull().default(0),
    total: money('total').notNull().default(0),
    notes: text('notes'),
    status: mysqlEnum('status', docStatuses).$type<DocStatus>().notNull().default('posted'),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
    voidEntryId: id('voidEntryId'),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('purchases_org_number_unique').on(t.orgId, t.number),
    index('purchases_org_date_idx').on(t.orgId, t.date),
    index('purchases_org_supplier_idx').on(t.orgId, t.supplierId),
  ],
)

export const purchaseItems = mysqlTable(
  'purchase_items',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId').notNull(),
    purchaseId: id('purchaseId')
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    productId: id('productId').references(() => products.id, { onDelete: 'restrict' }),
    description: varchar('description', { length: 255 }).notNull(),
    count: int('count', { unsigned: true }).notNull().default(0),
    grossWeightG: grams('grossWeightG').notNull().default(0),
    tareWeightG: grams('tareWeightG').notNull().default(0),
    netWeightG: grams('netWeightG').notNull().default(0),
    unitPrice: money('unitPrice').notNull().default(0),
    lineTotal: money('lineTotal').notNull().default(0),
    sortOrder: int('sortOrder').notNull().default(0),
  },
  (t) => [index('purchase_items_purchase_idx').on(t.purchaseId)],
)

export const purchaseExpenses = mysqlTable(
  'purchase_expenses',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId').notNull(),
    purchaseId: id('purchaseId')
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    amount: money('amount').notNull(),
    expenseDate: date('expenseDate', { mode: 'string' }).notNull(),
    paymentMethod: mysqlEnum('paymentMethod', paymentMethods).notNull().default('cash'),
    accountId: id('accountId').references(() => accounts.id, { onDelete: 'restrict' }),
    chequeId: id('chequeId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [index('purchase_expenses_purchase_idx').on(t.purchaseId)],
)

export const purchasePartners = mysqlTable(
  'purchase_partners',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId').notNull(),
    purchaseId: id('purchaseId')
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    partnerId: id('partnerId')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    shareBps: int('shareBps', { unsigned: true }).notNull(),
    shareAmount: money('shareAmount').notNull(),
  },
  (t) => [uniqueIndex('purchase_partners_unique').on(t.purchaseId, t.partnerId)],
)

/* ────────────────────────── سردخانه ────────────────────────── */

export const storageLots = mysqlTable(
  'storage_lots',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    lotNo: varchar('lotNo', { length: 32 }).notNull(),
    /** نام ماشین / بار — مبنای تفکیک فروش */
    title: varchar('title', { length: 255 }).notNull(),
    supplierId: id('supplierId')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    productId: id('productId').references(() => products.id, { onDelete: 'restrict' }),
    productName: varchar('productName', { length: 255 }).notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    inboundWeightG: grams('inboundWeightG').notNull(),
    remainingWeightG: grams('remainingWeightG').notNull(),
    costTotal: money('costTotal').notNull(),
    /** بهای تمام‌شدهٔ باقیماندهٔ بار — با هر فروش کاهش می‌یابد */
    remainingCost: money('remainingCost').notNull().default(0),
    /** میانگین بهای هر کیلوگرم (ریال) — مبنای بهای تمام‌شدهٔ فروش */
    avgCostPerKg: money('avgCostPerKg').notNull(),
    expensesTotal: money('expensesTotal').notNull().default(0),
    purchaseId: id('purchaseId').references(() => purchases.id, { onDelete: 'restrict' }),
    status: mysqlEnum('status', ['open', 'closed']).notNull().default('open'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('storage_lots_org_no_unique').on(t.orgId, t.lotNo),
    index('storage_lots_org_status_idx').on(t.orgId, t.status),
  ],
)

/* ────────────────────────── فروش ────────────────────────── */

export const sales = mysqlTable(
  'sales',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    number: int('number').notNull(),
    kind: mysqlEnum('kind', saleKinds).notNull().default('commission'),
    customerId: id('customerId')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    /** در فروش حق‌العمل: فروشندهٔ بار (طرف حساب بستانکار) */
    supplierId: id('supplierId').references(() => parties.id, { onDelete: 'restrict' }),
    lotId: id('lotId').references(() => storageLots.id, { onDelete: 'restrict' }),
    date: date('date', { mode: 'string' }).notNull(),
    saleType: mysqlEnum('saleType', saleTypes).notNull().default('credit'),
    mode: mysqlEnum('mode', saleModes).notNull().default('net_weight'),
    subtotal: money('subtotal').notNull().default(0),
    commissionTotal: money('commissionTotal').notNull().default(0),
    laborTotal: money('laborTotal').notNull().default(0),
    expenseTotal: money('expenseTotal').notNull().default(0),
    rounding: money('rounding').notNull().default(0),
    /** مبلغ خالص قابل دریافت از مشتری (در فروش حق‌العمل = مبلغ صافی) */
    netTotal: money('netTotal').notNull().default(0),
    /** بهای تمام‌شدهٔ بار فروش‌رفته (فروش عادی / سردخانه) — مبنای سود و ابطال */
    costTotal: money('costTotal').notNull().default(0),
    notes: text('notes'),
    status: mysqlEnum('status', docStatuses).$type<DocStatus>().notNull().default('posted'),
    shareToken: varchar('shareToken', { length: 64 }),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
    voidEntryId: id('voidEntryId'),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('sales_org_number_unique').on(t.orgId, t.number),
    uniqueIndex('sales_share_token_unique').on(t.shareToken),
    index('sales_org_date_idx').on(t.orgId, t.date),
    index('sales_org_customer_idx').on(t.orgId, t.customerId),
    index('sales_org_supplier_idx').on(t.orgId, t.supplierId),
    index('sales_org_kind_status_idx').on(t.orgId, t.kind, t.status),
  ],
)

export const saleItems = mysqlTable(
  'sale_items',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId').notNull(),
    saleId: id('saleId')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    productId: id('productId').references(() => products.id, { onDelete: 'restrict' }),
    description: varchar('description', { length: 255 }).notNull(),
    count: int('count', { unsigned: true }).notNull().default(0),
    grossWeightG: grams('grossWeightG').notNull().default(0),
    tareWeightG: grams('tareWeightG').notNull().default(0),
    netWeightG: grams('netWeightG').notNull().default(0),
    unitPrice: money('unitPrice').notNull().default(0),
    lineTotal: money('lineTotal').notNull().default(0),
    commissionBps: int('commissionBps', { unsigned: true }).notNull().default(0),
    commissionAmount: money('commissionAmount').notNull().default(0),
    /** دستمزد کارگری این ردیف (مبلغ ریالی) */
    laborAmount: money('laborAmount').notNull().default(0),
    sortOrder: int('sortOrder').notNull().default(0),
  },
  (t) => [index('sale_items_sale_idx').on(t.saleId)],
)

export const saleExpenses = mysqlTable(
  'sale_expenses',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId').notNull(),
    saleId: id('saleId')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    amount: money('amount').notNull(),
    expenseDate: date('expenseDate', { mode: 'string' }).notNull(),
    paymentMethod: mysqlEnum('paymentMethod', paymentMethods).notNull().default('cash'),
    accountId: id('accountId').references(() => accounts.id, { onDelete: 'restrict' }),
    chequeId: id('chequeId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [index('sale_expenses_sale_idx').on(t.saleId)],
)

export const salePartners = mysqlTable(
  'sale_partners',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId').notNull(),
    saleId: id('saleId')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    partnerId: id('partnerId')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    shareBps: int('shareBps', { unsigned: true }).notNull(),
    shareAmount: money('shareAmount').notNull(),
  },
  (t) => [uniqueIndex('sale_partners_unique').on(t.saleId, t.partnerId)],
)

/* ────────────────────────── دریافت و پرداخت ────────────────────────── */

export const settlements = mysqlTable(
  'settlements',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    number: int('number').notNull(),
    kind: mysqlEnum('kind', settlementKinds).notNull(),
    partyId: id('partyId')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    date: date('date', { mode: 'string' }).notNull(),
    cashAmount: money('cashAmount').notNull().default(0),
    chequeAmount: money('chequeAmount').notNull().default(0),
    /** کارت به کارت / ساتنا / پایا / کارتخوان — واریز یا برداشت از حساب بانکی */
    transferAmount: money('transferAmount').notNull().default(0),
    accountId: id('accountId').references(() => accounts.id, { onDelete: 'restrict' }),
    description: varchar('description', { length: 500 }),
    status: mysqlEnum('status', docStatuses).$type<DocStatus>().notNull().default('posted'),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
    voidEntryId: id('voidEntryId'),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('settlements_org_number_unique').on(t.orgId, t.number),
    index('settlements_org_date_idx').on(t.orgId, t.date),
    index('settlements_org_party_idx').on(t.orgId, t.partyId),
  ],
)

export const cheques = mysqlTable(
  'cheques',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    direction: mysqlEnum('direction', chequeDirections).notNull(),
    partyId: id('partyId')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    settlementId: id('settlementId').references(() => settlements.id, { onDelete: 'set null' }),
    chequeNo: varchar('chequeNo', { length: 32 }).notNull(),
    bankName: varchar('bankName', { length: 128 }).notNull(),
    bankAccount: varchar('bankAccount', { length: 64 }),
    amount: money('amount').notNull(),
    dueDate: date('dueDate', { mode: 'string' }).notNull(),
    status: mysqlEnum('status', chequeStatuses).notNull(),
    /** حسابی که برای وصول/پرداخت استفاده می‌شود */
    accountId: id('accountId').references(() => accounts.id, { onDelete: 'restrict' }),
    description: varchar('description', { length: 500 }),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (t) => [
    index('cheques_org_status_due_idx').on(t.orgId, t.status, t.dueDate),
    index('cheques_org_party_idx').on(t.orgId, t.partyId),
    check('cheques_amount_positive', sql`${t.amount} > 0`),
  ],
)

export const chequeEvents = mysqlTable(
  'cheque_events',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    orgId: id('orgId').notNull(),
    chequeId: id('chequeId')
      .notNull()
      .references(() => cheques.id, { onDelete: 'cascade' }),
    fromStatus: mysqlEnum('fromStatus', chequeStatuses),
    toStatus: mysqlEnum('toStatus', chequeStatuses).notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    note: varchar('note', { length: 255 }),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [index('cheque_events_cheque_idx').on(t.chequeId)],
)

export const transfers = mysqlTable(
  'transfers',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    number: int('number').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    fromAccountId: id('fromAccountId')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    toAccountId: id('toAccountId')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    amount: money('amount').notNull(),
    description: varchar('description', { length: 500 }),
    status: mysqlEnum('status', docStatuses).$type<DocStatus>().notNull().default('posted'),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
    voidEntryId: id('voidEntryId'),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('transfers_org_number_unique').on(t.orgId, t.number),
    index('transfers_org_date_idx').on(t.orgId, t.date),
    check('transfers_amount_positive', sql`${t.amount} > 0`),
  ],
)

export const loans = mysqlTable(
  'loans',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    lender: varchar('lender', { length: 255 }).notNull(),
    principal: money('principal').notNull(),
    installmentCount: int('installmentCount', { unsigned: true }).notNull(),
    accountId: id('accountId')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    date: date('date', { mode: 'string' }).notNull(),
    status: mysqlEnum('status', loanStatuses).$type<LoanStatus>().notNull().default('active'),
    description: varchar('description', { length: 500 }),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
    voidEntryId: id('voidEntryId'),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [index('loans_org_status_idx').on(t.orgId, t.status)],
)

export const loanInstallments = mysqlTable(
  'loan_installments',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId').notNull(),
    loanId: id('loanId')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    seq: int('seq', { unsigned: true }).notNull(),
    dueDate: date('dueDate', { mode: 'string' }).notNull(),
    principalAmount: money('principalAmount').notNull(),
    interestAmount: money('interestAmount').notNull().default(0),
    status: mysqlEnum('status', installmentStatuses).$type<InstallmentStatus>().notNull().default('pending'),
    paidDate: date('paidDate', { mode: 'string' }),
    accountId: id('accountId').references(() => accounts.id, { onDelete: 'restrict' }),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
  },
  (t) => [
    uniqueIndex('loan_installments_loan_seq_unique').on(t.loanId, t.seq),
    index('loan_installments_org_due_idx').on(t.orgId, t.status, t.dueDate),
  ],
)

/** رویدادهای نقدی متفرق: سود بانکی، حقوق، هزینهٔ عمومی، درآمد متفرقه */
export const cashEntries = mysqlTable(
  'cash_entries',
  {
    id: id('id').primaryKey(),
    orgId: id('orgId')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    number: int('number').notNull(),
    kind: mysqlEnum('kind', cashEntryKinds).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    amount: money('amount').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    accountId: id('accountId')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    partyId: id('partyId').references(() => parties.id, { onDelete: 'restrict' }),
    description: varchar('description', { length: 500 }),
    status: mysqlEnum('status', docStatuses).$type<DocStatus>().notNull().default('posted'),
    journalEntryId: id('journalEntryId').references(() => journalEntries.id, {
      onDelete: 'restrict',
    }),
    voidEntryId: id('voidEntryId'),
    createdBy: id('createdBy'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cash_entries_org_number_unique').on(t.orgId, t.number),
    index('cash_entries_org_date_idx').on(t.orgId, t.date),
  ],
)

/* ────────────────────────── انواع استنتاجی ────────────────────────── */

export type Organization = typeof organizations.$inferSelect
export type Membership = typeof memberships.$inferSelect
export type Invitation = typeof invitations.$inferSelect
export type Party = typeof parties.$inferSelect
export type Product = typeof products.$inferSelect
export type Account = typeof accounts.$inferSelect
export type JournalEntry = typeof journalEntries.$inferSelect
export type JournalLine = typeof journalLines.$inferSelect
export type Sale = typeof sales.$inferSelect
export type SaleItem = typeof saleItems.$inferSelect
export type SaleExpense = typeof saleExpenses.$inferSelect
export type SalePartner = typeof salePartners.$inferSelect
export type Purchase = typeof purchases.$inferSelect
export type PurchaseItem = typeof purchaseItems.$inferSelect
export type PurchaseExpense = typeof purchaseExpenses.$inferSelect
export type PurchasePartner = typeof purchasePartners.$inferSelect
export type StorageLot = typeof storageLots.$inferSelect
export type Settlement = typeof settlements.$inferSelect
export type Cheque = typeof cheques.$inferSelect
export type Transfer = typeof transfers.$inferSelect
export type Loan = typeof loans.$inferSelect
export type LoanInstallment = typeof loanInstallments.$inferSelect
export type CashEntry = typeof cashEntries.$inferSelect

export type DbColumn = AnyMySqlColumn
