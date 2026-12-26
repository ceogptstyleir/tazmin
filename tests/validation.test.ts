import { describe, expect, it } from 'vitest'
import {
  acceptInviteSchema,
  changePasswordSchema,
  createSettlementSchema,
  inviteMemberSchema,
  loginSchema,
  newOrgSchema,
  pageParamSchema,
  partyInputSchema,
  passwordSchema,
  periodLockSchema,
  registerOrgSchema,
  revokeSessionSchema,
  switchOrgSchema,
  updateMemberSchema,
  voidReasonSchema,
} from '@/lib/validation/schemas'

const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const UUID_2 = '3f2504e0-4f89-11d3-9a0c-0305e82c3302'
const DAY = '2026-12-26'

describe('authentication input', () => {
  it('normalizes emails so limits and lookups cannot be bypassed by case or whitespace', () => {
    expect(loginSchema.parse({ email: '  User@Example.COM ', password: 'ValidPass123' }).email).toBe('user@example.com')
    expect(loginSchema.safeParse({ email: 'not-an-email', password: 'ValidPass123' }).success).toBe(false)
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false)
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x'.repeat(129) }).success).toBe(false)
  })

  it('enforces the password policy', () => {
    expect(passwordSchema.safeParse('Sh0rt').success).toBe(false)
    expect(passwordSchema.safeParse('onlyletters').success).toBe(false)
    expect(passwordSchema.safeParse('123456789012').success).toBe(false)
    expect(passwordSchema.safeParse('a1'.repeat(65)).success).toBe(false)
    expect(passwordSchema.safeParse('ValidPass123').success).toBe(true)
    expect(passwordSchema.safeParse('a'.repeat(10) + '1').success).toBe(true)
  })

  it('requires a new password different from the current one', () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'ValidPass123', newPassword: 'ValidPass123' }).success,
    ).toBe(false)
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'ValidPass123', newPassword: 'AnotherPass456' }).success,
    ).toBe(true)
  })

  it('requires an organization name unless registering through a valid invitation', () => {
    const base = { name: 'علی رضایی', email: 'ali@example.com', password: 'ValidPass123' }
    expect(registerOrgSchema.safeParse(base).success).toBe(false)
    // فرم بدون نام مجموعه فیلد را به‌صورت رشتهٔ خالی می‌فرستد
    expect(registerOrgSchema.safeParse({ ...base, orgName: '' }).success).toBe(false)
    expect(registerOrgSchema.safeParse({ ...base, orgName: '   ' }).success).toBe(false)
    expect(registerOrgSchema.safeParse({ ...base, orgName: 'مغازهٔ علی' }).success).toBe(true)
    expect(registerOrgSchema.safeParse({ ...base, invite: 'abc' }).success).toBe(false)
    expect(registerOrgSchema.safeParse({ ...base, invite: 'A'.repeat(32) }).success).toBe(true)
    // حالت واقعی فرم دعوت: نام مجموعهٔ خالی + توکن معتبر
    expect(registerOrgSchema.safeParse({ ...base, orgName: '', invite: 'A'.repeat(32) }).success).toBe(true)
    expect(registerOrgSchema.parse({ ...base, orgName: '', invite: 'A'.repeat(32) }).orgName).toBeUndefined()
    expect(registerOrgSchema.safeParse({ ...base, invite: `${'A'.repeat(32)}; DROP TABLE user` }).success).toBe(false)
  })

  it('never accepts a session token from the client, only an opaque id', () => {
    expect(revokeSessionSchema.safeParse({ token: 'anything' }).success).toBe(false)
    expect(revokeSessionSchema.safeParse({ sessionId: 'abc123' }).success).toBe(false)
    expect(revokeSessionSchema.safeParse({ sessionId: `${'a'.repeat(32)}' OR 1=1` }).success).toBe(false)
    expect(revokeSessionSchema.safeParse({ sessionId: 'a'.repeat(32) }).success).toBe(true)
  })

  it('only switches to well-formed organization ids', () => {
    expect(switchOrgSchema.safeParse({ orgId: UUID }).success).toBe(true)
    expect(switchOrgSchema.safeParse({ orgId: '1' }).success).toBe(false)
    expect(switchOrgSchema.safeParse({ orgId: UUID, role: 'owner' }).success).toBe(true)
    // فیلد اضافی (role) حذف می‌شود و به سرویس نمی‌رسد
    expect(switchOrgSchema.parse({ orgId: UUID, role: 'owner' })).toEqual({ orgId: UUID })
  })
})

describe('membership input', () => {
  it('only allows roles that can be delegated (never owner)', () => {
    expect(inviteMemberSchema.safeParse({ email: 'A@Example.com', role: 'owner' }).success).toBe(false)
    expect(inviteMemberSchema.parse({ email: ' A@Example.com ', role: 'seller' })).toEqual({
      email: 'a@example.com',
      role: 'seller',
    })
    expect(inviteMemberSchema.safeParse({ email: 'a@example.com', role: 'SELLER' }).success).toBe(false)
    expect(updateMemberSchema.safeParse({ membershipId: UUID, role: 'owner', isActive: true }).success).toBe(false)
    expect(updateMemberSchema.safeParse({ membershipId: UUID, role: 'admin', isActive: 'yes' }).success).toBe(false)
  })

  it('validates invitation tokens and new organization names', () => {
    expect(acceptInviteSchema.safeParse({ token: 'A'.repeat(32) }).success).toBe(true)
    expect(acceptInviteSchema.safeParse({ token: '' }).success).toBe(false)
    expect(newOrgSchema.safeParse({ orgName: '  م  ' }).success).toBe(false)
    expect(newOrgSchema.parse({ orgName: '  مجموعهٔ جدید  ' })).toEqual({ orgName: 'مجموعهٔ جدید' })
  })
})

describe('finance and document input', () => {
  const base = { kind: 'receipt' as const, partyId: UUID, date: DAY, cashAmount: 0, transferAmount: 0, accountId: null }
  const row = (chequeNo: string, amount: number) => ({
    chequeNo,
    bankName: 'بانک ملی',
    bankAccount: '',
    dueDate: '2027-01-01',
    amount,
  })

  it('requires the cheque rows to add up to the cheque amount', () => {
    expect(
      createSettlementSchema.safeParse({ ...base, chequeAmount: 10_000, cheques: [row('1', 6_000), row('2', 4_000)] })
        .success,
    ).toBe(true)
    expect(
      createSettlementSchema.safeParse({ ...base, chequeAmount: 9_000, cheques: [row('1', 6_000), row('2', 4_000)] })
        .success,
    ).toBe(false)
  })

  it('requires cheque details when a cheque amount is given', () => {
    expect(createSettlementSchema.safeParse({ ...base, chequeAmount: 5_000 }).success).toBe(false)
    expect(
      createSettlementSchema.safeParse({
        ...base,
        chequeAmount: 5_000,
        cheque: { chequeNo: '1', bankName: 'بانک ملی', bankAccount: '', dueDate: '2027-01-01' },
      }).success,
    ).toBe(true)
  })

  it('requires a positive total and a bank account for transfers', () => {
    expect(createSettlementSchema.safeParse({ ...base, cashAmount: 0 }).success).toBe(false)
    expect(createSettlementSchema.safeParse({ ...base, cashAmount: -5 }).success).toBe(false)
    expect(createSettlementSchema.safeParse({ ...base, cashAmount: 1_000 }).success).toBe(true)
    expect(createSettlementSchema.safeParse({ ...base, cashAmount: 1_000, transferAmount: 2_000 }).success).toBe(false)
    expect(
      createSettlementSchema.safeParse({ ...base, cashAmount: 1_000, transferAmount: 2_000, accountId: UUID_2 })
        .success,
    ).toBe(true)
    // مبلغ غیرعددی و اعشاری رد می‌شود
    expect(createSettlementSchema.safeParse({ ...base, cashAmount: 1_000.5 }).success).toBe(false)
    expect(createSettlementSchema.safeParse({ ...base, cashAmount: '1000' }).success).toBe(false)
  })

  it('bounds the number of cheques and rejects impossible dates', () => {
    const many = Array.from({ length: 13 }, (_, i) => row(String(i), 1))
    expect(createSettlementSchema.safeParse({ ...base, chequeAmount: 13, cheques: many }).success).toBe(false)
    expect(createSettlementSchema.safeParse({ ...base, cashAmount: 1_000, date: '2026-02-30' }).success).toBe(false)
  })

  it('strips unknown fields so the client cannot inject organization or role', () => {
    const parsed = createSettlementSchema.parse({ ...base, cashAmount: 1_000, orgId: UUID_2, role: 'owner' })
    expect(parsed).not.toHaveProperty('orgId')
    expect(parsed).not.toHaveProperty('role')
  })

  it('demands a meaningful void reason', () => {
    expect(voidReasonSchema.safeParse('ab').success).toBe(false)
    expect(voidReasonSchema.safeParse('   ').success).toBe(false)
    expect(voidReasonSchema.safeParse('x'.repeat(256)).success).toBe(false)
    expect(voidReasonSchema.parse('  اشتباه در وزن  ')).toBe('اشتباه در وزن')
  })

  it('accepts only a real date or null for the period lock', () => {
    expect(periodLockSchema.safeParse({ closedBefore: null }).success).toBe(true)
    expect(periodLockSchema.safeParse({ closedBefore: DAY }).success).toBe(true)
    expect(periodLockSchema.safeParse({ closedBefore: 'دیروز' }).success).toBe(false)
    expect(periodLockSchema.safeParse({}).success).toBe(false)
  })
})

describe('party input', () => {
  it('requires a name and a known kind', () => {
    expect(partyInputSchema.safeParse({ kind: 'customer', name: 'ع', openingBalance: 0 }).success).toBe(false)
    expect(partyInputSchema.safeParse({ kind: 'enemy', name: 'مشتری', openingBalance: 0 }).success).toBe(false)
    expect(partyInputSchema.safeParse({ kind: 'customer', name: 'مشتری جدید', openingBalance: 0 }).success).toBe(true)
  })
})

describe('list parameters', () => {
  it('coerces and bounds page numbers instead of failing the request', () => {
    expect(pageParamSchema.parse('3')).toBe(3)
    expect(pageParamSchema.parse(5)).toBe(5)
    expect(pageParamSchema.parse('abc')).toBe(1)
    expect(pageParamSchema.parse('')).toBe(1)
    expect(pageParamSchema.parse('0')).toBe(1)
    expect(pageParamSchema.parse('-5')).toBe(1)
    expect(pageParamSchema.parse('2.5')).toBe(1)
    expect(pageParamSchema.parse('999999')).toBe(1)
  })
})
