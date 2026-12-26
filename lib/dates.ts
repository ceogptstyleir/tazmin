import { toPersianDigits } from '@/lib/money'

export const TEHRAN_TZ = 'Asia/Tehran'

/** تاریخ امروز به وقت تهران — YYYY-MM-DD (مبنای همهٔ اسناد) */
export function todayISO(now: Date = new Date()): string {
  // en-CA دقیقاً YYYY-MM-DD می‌دهد
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TEHRAN_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** اعتبارسنجی تاریخ میلادی ISO (شامل بررسی وجود روز در ماه) */
export function isValidISODate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

const jalaliFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'UTC',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** نمایش شمسی تاریخ ISO: ۱۴۰۴/۱۰/۰۵ */
export function formatJalali(iso: string | null | undefined): string {
  if (!iso || !isValidISODate(iso)) return '—'
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  try {
    return jalaliFormatter.format(new Date(Date.UTC(y, m - 1, d))).replace(/\u200f/g, '')
  } catch {
    return iso
  }
}

/** نمایش شمسی + ساعت به وقت تهران برای timestamp */
export function formatJalaliDateTime(date: Date | string | null | undefined): string {
  if (!date) return '—'
  const dt = typeof date === 'string' ? new Date(date) : date
  if (Number.isNaN(dt.getTime())) return '—'
  const iso = todayISO(dt)
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: TEHRAN_TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt)
  return `${formatJalali(iso)} — ${toPersianDigits(time)}`
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

/** افزودن ماه به تاریخ ISO با خوشه‌بندی روز پایان ماه (۳۱ ژانویه + ۱ ماه = ۲۸/۲۹ فوریه) */
export function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const targetMonth = m - 1 + months
  const ty = y + Math.floor(targetMonth / 12)
  const tm = ((targetMonth % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate()
  const td = Math.min(d, lastDay)
  return new Date(Date.UTC(ty, tm, td)).toISOString().slice(0, 10)
}

/** ابتدا و انتهای ماه جاری میلادی به وقت تهران (برای گزارش‌های پیش‌فرض) */
export function currentMonthRange(now: Date = new Date()): { from: string; to: string } {
  const today = todayISO(now)
  const from = `${today.slice(0, 8)}01`
  return { from, to: today }
}

const jalaliPartsFormatter = new Intl.DateTimeFormat('en-US-u-ca-persian', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
})

const jalaliMonthFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'UTC',
  month: 'long',
})

/** سال/ماه/روز شمسی یک تاریخ ISO (خودِ تاریخ، بدون زمان) */
export function jalaliParts(iso: string): { jy: number; jm: number; jd: number } {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const parts = jalaliPartsFormatter.formatToParts(new Date(Date.UTC(y, m - 1, d)))
  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return { jy: read('year'), jm: read('month'), jd: read('day') }
}

/** نام ماه شمسی: «مهر» */
export function jalaliMonthName(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return jalaliMonthFormatter.format(new Date(Date.UTC(y, m - 1, d))).replace(/\u200f/g, '')
}

/** برچسب ماه شمسی: «مهر ۱۴۰۵» */
export function jalaliMonthLabel(iso: string): string {
  const { jy } = jalaliParts(iso)
  return `${jalaliMonthName(iso)} ${toPersianDigits(jy)}`
}

/** اولین روز ماه شمسیِ حاوی تاریخ داده‌شده (ISO) */
export function startOfJalaliMonth(iso: string): string {
  const { jy, jm } = jalaliParts(iso)
  let cursor = iso
  for (let i = 0; i < 32; i++) {
    const previous = addDaysISO(cursor, -1)
    const parts = jalaliParts(previous)
    if (parts.jy !== jy || parts.jm !== jm) return cursor
    cursor = previous
  }
  return cursor
}

/** اولین روز سال شمسیِ حاوی تاریخ داده‌شده (ISO) */
export function startOfJalaliYear(iso: string): string {
  const { jy } = jalaliParts(iso)
  let cursor = startOfJalaliMonth(iso)
  for (let i = 0; i < 13; i++) {
    const previous = startOfJalaliMonth(addDaysISO(cursor, -1))
    if (jalaliParts(previous).jy !== jy) return cursor
    cursor = previous
  }
  return cursor
}

/** ماه شمسی جاری به وقت تهران: از اول ماه تا امروز */
export function currentJalaliMonthRange(now: Date = new Date()): { from: string; to: string } {
  const today = todayISO(now)
  return { from: startOfJalaliMonth(today), to: today }
}

/** سال شمسی جاری به وقت تهران: از اول فروردین تا امروز */
export function currentJalaliYearRange(now: Date = new Date()): { from: string; to: string } {
  const today = todayISO(now)
  return { from: startOfJalaliYear(today), to: today }
}

/** ابتدای n ماه شمسی اخیر (شامل ماه جاری) تا امروز — برای نمودار ماهانه */
export function lastJalaliMonthsRange(count: number, now: Date = new Date()): { from: string; to: string } {
  const today = todayISO(now)
  let from = startOfJalaliMonth(today)
  for (let i = 1; i < count; i++) from = startOfJalaliMonth(addDaysISO(from, -1))
  return { from, to: today }
}
