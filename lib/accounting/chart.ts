/**
 * دفتر حساب‌های پیش‌فرض هر مجموعه (Chart of Accounts).
 * هنگام ساخت مجموعه، این حساب‌ها به صورت اتمیک ساخته می‌شوند.
 */
import type { AccountType } from '@/lib/domain'

export type SystemAccountKey =
  | 'cash'
  | 'bank'
  | 'receivable'
  | 'cheques_in_hand'
  | 'cheques_in_collection'
  | 'inventory'
  | 'inventory_storage'
  | 'goods_on_ground'
  | 'payable'
  | 'cheques_payable'
  | 'partner'
  | 'loan'
  | 'equity'
  | 'profit_distribution'
  | 'income_commission'
  | 'income_labor'
  | 'income_freight'
  | 'income_sales'
  | 'income_bank'
  | 'income_rounding'
  | 'income_other'
  | 'cogs'
  | 'expense_freight'
  | 'expense_labor'
  | 'expense_salary'
  | 'expense_general'
  | 'expense_bank'

export type SystemAccountDef = {
  key: SystemAccountKey
  code: string
  name: string
  type: AccountType
  isMoney: boolean
  isSystem: boolean
}

export const SYSTEM_ACCOUNTS: readonly SystemAccountDef[] = [
  { key: 'cash', code: '1010', name: 'صندوق', type: 'asset', isMoney: true, isSystem: true },
  { key: 'bank', code: '1020', name: 'بانک', type: 'asset', isMoney: true, isSystem: true },
  { key: 'receivable', code: '1101', name: 'حساب مشتریان', type: 'asset', isMoney: false, isSystem: true },
  { key: 'cheques_in_hand', code: '1103', name: 'چک‌های نزد صندوق', type: 'asset', isMoney: false, isSystem: true },
  {
    key: 'cheques_in_collection',
    code: '1104',
    name: 'چک‌های در جریان وصول',
    type: 'asset',
    isMoney: false,
    isSystem: true,
  },
  { key: 'inventory', code: '1105', name: 'موجودی کالا', type: 'asset', isMoney: false, isSystem: true },
  { key: 'inventory_storage', code: '1106', name: 'موجودی سردخانه', type: 'asset', isMoney: false, isSystem: true },
  { key: 'goods_on_ground', code: '1107', name: 'بار روی زمین', type: 'asset', isMoney: false, isSystem: true },
  { key: 'payable', code: '2101', name: 'حساب فروشندگان', type: 'liability', isMoney: false, isSystem: true },
  { key: 'cheques_payable', code: '2103', name: 'چک‌های پرداختنی', type: 'liability', isMoney: false, isSystem: true },
  { key: 'partner', code: '2201', name: 'حساب شرکا', type: 'liability', isMoney: false, isSystem: true },
  { key: 'loan', code: '2202', name: 'تسهیلات بانکی', type: 'liability', isMoney: false, isSystem: true },
  { key: 'equity', code: '3101', name: 'سرمایه', type: 'equity', isMoney: false, isSystem: true },
  {
    key: 'profit_distribution',
    code: '3102',
    name: 'تقسیم سود بین شرکا',
    type: 'equity',
    isMoney: false,
    isSystem: true,
  },
  {
    key: 'income_commission',
    code: '4101',
    name: 'درآمد کارمزد حق‌العمل',
    type: 'income',
    isMoney: false,
    isSystem: true,
  },
  { key: 'income_labor', code: '4102', name: 'درآمد کارگری', type: 'income', isMoney: false, isSystem: true },
  { key: 'income_freight', code: '4103', name: 'درآمد کرایه و مخارج', type: 'income', isMoney: false, isSystem: true },
  { key: 'income_sales', code: '4104', name: 'درآمد فروش', type: 'income', isMoney: false, isSystem: true },
  { key: 'income_bank', code: '4105', name: 'سود بانکی', type: 'income', isMoney: false, isSystem: true },
  { key: 'income_rounding', code: '4106', name: 'رُند صافی', type: 'income', isMoney: false, isSystem: true },
  { key: 'income_other', code: '4107', name: 'درآمد متفرقه', type: 'income', isMoney: false, isSystem: true },
  { key: 'cogs', code: '5101', name: 'بهای تمام‌شده کالای فروش‌رفته', type: 'expense', isMoney: false, isSystem: true },
  {
    key: 'expense_freight',
    code: '6101',
    name: 'هزینه کرایه و مخارج',
    type: 'expense',
    isMoney: false,
    isSystem: true,
  },
  { key: 'expense_labor', code: '6102', name: 'هزینه دستمزد کارگری', type: 'expense', isMoney: false, isSystem: true },
  { key: 'expense_salary', code: '6103', name: 'حقوق و دستمزد', type: 'expense', isMoney: false, isSystem: true },
  { key: 'expense_general', code: '6104', name: 'هزینه‌های عمومی', type: 'expense', isMoney: false, isSystem: true },
  { key: 'expense_bank', code: '6105', name: 'سود تسهیلات', type: 'expense', isMoney: false, isSystem: true },
] as const

export function systemAccountByKey(key: SystemAccountKey): SystemAccountDef {
  const found = SYSTEM_ACCOUNTS.find((a) => a.key === key)
  if (!found) throw new Error(`Unknown system account: ${key}`)
  return found
}

/** حساب طرف‌حساب متناسب با نوع طرف‌حساب */
export function partyAccountKey(kind: 'customer' | 'supplier' | 'partner' | 'employee' | 'other'): SystemAccountKey {
  switch (kind) {
    case 'customer':
      return 'receivable'
    case 'supplier':
    case 'employee':
    case 'other':
      return 'payable'
    case 'partner':
      return 'partner'
  }
}
