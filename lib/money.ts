/**
 * ابزارهای پول و وزن — همه‌جا عدد صحیح.
 * پول: ریال (bigint) — وزن: گرم (bigint)
 */

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d)
}

export function toEnglishDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
}

/** حداکثر مبلغ مجاز هر سند: ۱٬۰۰۰ میلیارد ریال (۱۰۰ میلیارد تومان) */
export const MAX_AMOUNT_RIAL = 1_000_000_000_000
/** حداکثر وزن مجاز هر ردیف: ۱٬۰۰۰ تن */
export const MAX_WEIGHT_G = 1_000_000_000

/**
 * رشتهٔ ورودی کاربر (با جداکنندهٔ هزارگان، ارقام فارسی، ممیز وزن) را به عدد صحیح تبدیل می‌کند.
 * null یعنی ورودی نامعتبر است؛ هرگز NaN برنمی‌گرداند.
 */
export function parseIntegerInput(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : null
  }
  const normalized = toEnglishDigits(raw)
    .replace(/[,٬\s\u200c]/g, '')
    .trim()
  if (!/^\d{1,16}$/.test(normalized)) return null
  const value = Number(normalized)
  return Number.isSafeInteger(value) ? value : null
}

/** ورودی کیلوگرم (ممکن است اعشار داشته باشد) → گرم */
export function parseKgToGrams(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const normalized = toEnglishDigits(String(raw))
    .replace(/[,٬\s\u200c]/g, '')
    .replace(/٫/g, '.')
    .trim()
  if (normalized === '') return 0
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(normalized)) return null
  const grams = Math.round(Number(normalized) * 1000)
  if (!Number.isSafeInteger(grams) || grams < 0 || grams > MAX_WEIGHT_G) return null
  return grams
}

export function gramsToKgString(grams: number): string {
  const kg = grams / 1000
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

/** نمایش وزن به کیلوگرم با ارقام فارسی */
export function formatKg(grams: number): string {
  return `${toPersianDigits(gramsToKgString(grams)).replace('.', '٫')} کیلو`
}

/** نمایش ریالی با جداکنندهٔ هزارگان و ارقام فارسی */
export function formatRial(rial: number, opts: { unit?: boolean } = {}): string {
  const { unit = true } = opts
  const sign = rial < 0 ? '−' : ''
  const abs = Math.abs(Math.trunc(rial))
  const grouped = String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, '٬')
  return `${sign}${toPersianDigits(grouped)}${unit ? ' ریال' : ''}`
}

const WORDS_ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'] as const
const WORDS_TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'] as const
const WORDS_TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'] as const
const WORDS_HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'] as const
const WORDS_SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد'] as const

function threeDigitsToWords(value: number): string {
  const parts: string[] = []
  const hundreds = Math.floor(value / 100)
  const rest = value % 100
  if (hundreds > 0) parts.push(WORDS_HUNDREDS[hundreds] ?? '')
  if (rest >= 10 && rest < 20) {
    parts.push(WORDS_TEENS[rest - 10] ?? '')
  } else {
    const tens = Math.floor(rest / 10)
    const ones = rest % 10
    if (tens > 0) parts.push(WORDS_TENS[tens] ?? '')
    if (ones > 0) parts.push(WORDS_ONES[ones] ?? '')
  }
  return parts.join(' و ')
}

/**
 * تبدیل مبلغ صحیح ریالی به حروف فارسی (برای درج در فاکتور و صافی).
 * پشتیبانی تا ۹۹۹ هزار میلیارد ریال؛ خروجی بدون واحد «ریال» است.
 */
export function rialToWords(amount: number): string {
  if (!Number.isFinite(amount)) return ''
  const negative = amount < 0
  let n = Math.abs(Math.trunc(amount))
  if (n === 0) return 'صفر'

  const groups: number[] = []
  while (n > 0) {
    groups.push(n % 1000)
    n = Math.floor(n / 1000)
  }

  const parts: string[] = []
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i] ?? 0
    if (group === 0) continue
    const words = threeDigitsToWords(group)
    const scale = WORDS_SCALES[i] ?? ''
    parts.push(scale ? `${words} ${scale}` : words)
  }
  return `${negative ? 'منفی ' : ''}${parts.join(' و ')}`
}

/** نمایش خلاصهٔ مبالغ بزرگ برای کارت‌های آماری: ۱۲٫۵ میلیون ریال */
export function formatRialCompact(rial: number): string {
  const sign = rial < 0 ? '−' : ''
  const abs = Math.abs(rial)
  if (abs >= 1_000_000_000) {
    return `${sign}${toPersianDigits((abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1))} میلیارد`
  }
  if (abs >= 1_000_000) {
    return `${sign}${toPersianDigits((abs / 1_000_000).toFixed(abs >= 100_000_000 ? 0 : 1))} میلیون`
  }
  return formatRial(rial, { unit: false })
}

/** درصد پایه‌واحد → رشتهٔ درصد: ۵۰۰ → «۵٪» */
export function formatBps(bps: number): string {
  const pct = bps / 100
  const text = Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
  return `${toPersianDigits(text).replace('.', '٫')}٪`
}

/** ورودی درصد (مثلاً ۵ یا ۵٫۵) → پایه‌واحد (۵۰۰ یا ۵۵۰) */
export function parsePercentToBps(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const normalized = toEnglishDigits(String(raw))
    .replace(/[,٬\s\u200c]/g, '')
    .replace(/٫/g, '.')
    .trim()
  if (normalized === '') return 0
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(normalized)) return null
  const bps = Math.round(Number(normalized) * 100)
  return bps >= 0 && bps <= 10_000 ? bps : null
}

export function applyBps(amount: number, bps: number): number {
  return Math.round((amount * bps) / 10_000)
}

/**
 * رُند کردن مبلغ صافی. خروجی: مبلغ رُندشده و «اختلاف رُند» (مثبت = به نفع صندوق).
 */
export function roundAmount(
  amount: number,
  mode: 'none' | 'nearest_1000' | 'nearest_10000',
): {
  rounded: number
  diff: number
} {
  if (mode === 'none') return { rounded: amount, diff: 0 }
  const step = mode === 'nearest_1000' ? 1000 : 10_000
  const rounded = Math.round(amount / step) * step
  return { rounded, diff: rounded - amount }
}

/** جمع امن اعداد صحیح غیرمنفی با بررسی سرریز */
export function sumAmounts(values: readonly number[]): number {
  let total = 0
  for (const v of values) {
    if (!Number.isSafeInteger(v) || v < 0) throw new Error('Invalid amount in sum')
    total += v
    if (!Number.isSafeInteger(total)) throw new Error('Amount overflow')
  }
  return total
}

export function toSafeInt(value: unknown, field: string): number {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isSafeInteger(n)) {
    throw new Error(`Invalid integer for ${field}`)
  }
  return n
}
