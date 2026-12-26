import { describe, expect, it } from 'vitest'
import {
  currentJalaliMonthRange,
  currentJalaliYearRange,
  formatJalali,
  jalaliMonthLabel,
  jalaliParts,
  lastJalaliMonthsRange,
  startOfJalaliMonth,
  startOfJalaliYear,
} from '@/lib/dates'

describe('Jalali period helpers', () => {
  it('reads Jalali year/month/day from an ISO date', () => {
    expect(jalaliParts('2026-12-26')).toEqual({ jy: 1405, jm: 10, jd: 5 })
    expect(jalaliParts('2026-03-21')).toEqual({ jy: 1405, jm: 1, jd: 1 })
    expect(jalaliParts('2027-03-21')).toEqual({ jy: 1406, jm: 1, jd: 1 })
  })

  it('finds the first day of the Jalali month and year', () => {
    expect(startOfJalaliMonth('2026-12-26')).toBe('2026-12-22')
    expect(startOfJalaliMonth('2026-12-22')).toBe('2026-12-22')
    expect(startOfJalaliMonth('2026-12-21')).toBe('2026-11-22')
    expect(startOfJalaliYear('2026-12-26')).toBe('2026-03-21')
  })

  it('labels months in Persian with Persian digits', () => {
    expect(jalaliMonthLabel('2026-12-26')).toBe('دی ۱۴۰۵')
    expect(formatJalali('2026-12-26')).toBe('۱۴۰۵/۱۰/۰۵')
  })

  it('builds month/year ranges ending today (Tehran time)', () => {
    const now = new Date('2026-12-26T10:00:00Z')
    expect(currentJalaliMonthRange(now)).toEqual({ from: '2026-12-22', to: '2026-12-26' })
    expect(currentJalaliYearRange(now)).toEqual({ from: '2026-03-21', to: '2026-12-26' })
  })

  it('covers the last N Jalali months including the current one', () => {
    // ۶ ماه شمسی اخیر از اول مرداد ۱۴۰۵ (۲۳ ژوئیه ۲۰۲۶)
    expect(lastJalaliMonthsRange(6, new Date('2026-12-26T10:00:00Z'))).toEqual({ from: '2026-07-23', to: '2026-12-26' })
    expect(lastJalaliMonthsRange(1, new Date('2026-12-26T10:00:00Z'))).toEqual({ from: '2026-12-22', to: '2026-12-26' })
  })
})
