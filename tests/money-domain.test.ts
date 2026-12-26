import { describe, expect, it } from 'vitest'
import {
  applyBps,
  formatBps,
  formatKg,
  formatRial,
  parseIntegerInput,
  parseKgToGrams,
  parsePercentToBps,
  rialToWords,
  roundAmount,
} from '@/lib/money'
import { addDaysISO, addMonthsISO, formatJalali, isValidISODate, todayISO } from '@/lib/dates'
import { permissionsForRole, roleHasPermission, roles } from '@/lib/domain'

describe('money helpers', () => {
  it('parses Persian and grouped integer input', () => {
    expect(parseIntegerInput('۱۲٬۵۰۰٬۰۰۰')).toBe(12_500_000)
    expect(parseIntegerInput('1,250,000')).toBe(1_250_000)
    expect(parseIntegerInput(' 42 ')).toBe(42)
    expect(parseIntegerInput('12.5')).toBeNull()
    expect(parseIntegerInput('-5')).toBeNull()
    expect(parseIntegerInput('abc')).toBeNull()
  })

  it('parses kg to grams with up to 3 decimals', () => {
    expect(parseKgToGrams('12.5')).toBe(12_500)
    expect(parseKgToGrams('12٫345')).toBe(12_345)
    expect(parseKgToGrams('')).toBe(0)
    expect(parseKgToGrams('1.2345')).toBeNull()
  })

  it('formats rial and kg with Persian digits', () => {
    expect(formatRial(12_500_000)).toBe('۱۲٬۵۰۰٬۰۰۰ ریال')
    expect(formatRial(-5000, { unit: false })).toBe('−۵٬۰۰۰')
    expect(formatKg(12_500)).toBe('۱۲٫۵ کیلو')
    expect(formatBps(500)).toBe('۵٪')
    expect(formatBps(550)).toBe('۵٫۵٪')
  })

  it('spells rial amounts in Persian words', () => {
    expect(rialToWords(0)).toBe('صفر')
    expect(rialToWords(7)).toBe('هفت')
    expect(rialToWords(19)).toBe('نوزده')
    expect(rialToWords(20)).toBe('بیست')
    expect(rialToWords(120)).toBe('صد و بیست')
    expect(rialToWords(1001)).toBe('یک هزار و یک')
    expect(rialToWords(2_500_000)).toBe('دو میلیون و پانصد هزار')
    expect(rialToWords(132_000_000)).toBe('صد و سی و دو میلیون')
    expect(rialToWords(1_234_567_890)).toBe(
      'یک میلیارد و دویست و سی و چهار میلیون و پانصد و شصت و هفت هزار و هشتصد و نود',
    )
    expect(rialToWords(-1500)).toBe('منفی یک هزار و پانصد')
  })

  it('converts percentages and applies basis points', () => {
    expect(parsePercentToBps('5')).toBe(500)
    expect(parsePercentToBps('5.5')).toBe(550)
    expect(parsePercentToBps('101')).toBeNull()
    expect(applyBps(10_000_000, 500)).toBe(500_000)
  })

  it('rounds amounts with the configured mode', () => {
    expect(roundAmount(1_000_499, 'nearest_1000')).toEqual({ rounded: 1_000_000, diff: -499 })
    expect(roundAmount(1_000_500, 'nearest_1000')).toEqual({ rounded: 1_001_000, diff: 500 })
    expect(roundAmount(1_000_500, 'none')).toEqual({ rounded: 1_000_500, diff: 0 })
    expect(roundAmount(12_345_678, 'nearest_10000').rounded % 10_000).toBe(0)
  })
})

describe('date helpers', () => {
  it('validates ISO dates strictly', () => {
    expect(isValidISODate('2026-12-25')).toBe(true)
    expect(isValidISODate('2026-02-30')).toBe(false)
    expect(isValidISODate('2026-13-01')).toBe(false)
    expect(isValidISODate('26-12-25')).toBe(false)
  })

  it('adds days and months safely', () => {
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonthsISO('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsISO('2026-12-15', 2)).toBe('2027-02-15')
  })

  it('formats ISO dates to Jalali and computes today in Tehran', () => {
    expect(formatJalali('2026-03-21')).toContain('۱۴۰۵')
    expect(todayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('permissions', () => {
  it('owner has every permission and viewer cannot write', () => {
    expect(roleHasPermission('owner', 'users.manage')).toBe(true)
    expect(roleHasPermission('owner', 'settings.manage')).toBe(true)
    expect(roleHasPermission('viewer', 'sales.view')).toBe(true)
    expect(roleHasPermission('viewer', 'sales.create')).toBe(false)
    expect(roleHasPermission('seller', 'sales.create')).toBe(true)
    expect(roleHasPermission('seller', 'sales.void')).toBe(false)
    expect(roleHasPermission('cashier', 'cheques.manage')).toBe(true)
    expect(roleHasPermission('accountant', 'audit.view')).toBe(true)
    for (const role of roles) {
      expect(permissionsForRole(role).length).toBeGreaterThan(0)
    }
  })
})
