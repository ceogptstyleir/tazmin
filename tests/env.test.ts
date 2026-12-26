import { afterEach, describe, expect, it, vi } from 'vitest'
import { findEnvProblems, publicAppUrl, registrationMode, reportEnvProblems, trustedProxies } from '@/lib/env'

const VALID_SECRET = 'x'.repeat(48)

function env(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    BETTER_AUTH_SECRET: VALID_SECRET,
    DATABASE_URL: 'mysql://tazmin:pass@localhost:3306/tazmin',
    REGISTRATION_MODE: 'open',
    ...overrides,
  }
}

describe('environment validation', () => {
  it('accepts a complete configuration', () => {
    expect(findEnvProblems(env())).toEqual([])
  })

  it('rejects a missing, short or example secret', () => {
    expect(findEnvProblems(env({ BETTER_AUTH_SECRET: undefined }))[0]?.key).toBe('BETTER_AUTH_SECRET')
    expect(findEnvProblems(env({ BETTER_AUTH_SECRET: '   ' }))).toHaveLength(1)
    expect(findEnvProblems(env({ BETTER_AUTH_SECRET: 'too-short-secret' }))).toHaveLength(1)
    expect(findEnvProblems(env({ BETTER_AUTH_SECRET: 'یک-رشته-تصادفی-طولانی-حداقل-۳۲-کاراکتر' }))).toHaveLength(1)
    expect(findEnvProblems(env({ BETTER_AUTH_SECRET: 'better-auth-secret-123456789' }))).toHaveLength(1)
    expect(findEnvProblems(env({ BETTER_AUTH_SECRET: 'better-auth-secret-12345678901234567890' }))).toHaveLength(1)
  })

  it('requires a database url and a known registration mode', () => {
    expect(findEnvProblems(env({ DATABASE_URL: undefined })).map((p) => p.key)).toEqual(['DATABASE_URL'])
    expect(findEnvProblems(env({ REGISTRATION_MODE: 'anything' })).map((p) => p.key)).toEqual(['REGISTRATION_MODE'])
    expect(findEnvProblems(env({ REGISTRATION_MODE: 'invite' }))).toEqual([])
    expect(findEnvProblems(env({ REGISTRATION_MODE: undefined }))).toEqual([])
  })

  it('reports every problem at once', () => {
    const problems = findEnvProblems(env({ BETTER_AUTH_SECRET: '', DATABASE_URL: '', REGISTRATION_MODE: 'x' }))
    expect(problems.map((p) => p.key).sort()).toEqual(['BETTER_AUTH_SECRET', 'DATABASE_URL', 'REGISTRATION_MODE'])
  })
})

describe('environment helpers', () => {
  it('reads the registration mode safely', () => {
    expect(registrationMode(env({ REGISTRATION_MODE: 'invite' }))).toBe('invite')
    expect(registrationMode(env({ REGISTRATION_MODE: 'OPEN' }))).toBe('open')
    expect(registrationMode(env({ REGISTRATION_MODE: undefined }))).toBe('open')
  })

  it('parses trusted proxies and ignores blank entries', () => {
    expect(trustedProxies(env({ TRUSTED_PROXIES: ' 10.0.0.1 , 172.16.0.0/12 ,, ' }))).toEqual([
      '10.0.0.1',
      '172.16.0.0/12',
    ])
    expect(trustedProxies(env({ TRUSTED_PROXIES: undefined }))).toEqual([])
  })

  it('builds the public app url without a trailing slash', () => {
    expect(publicAppUrl(env({ BETTER_AUTH_URL: 'https://tazmin.example.com/' }))).toBe('https://tazmin.example.com')
    expect(publicAppUrl(env({ NEXT_PUBLIC_APP_URL: 'https://x.example' }))).toBe('https://x.example')
    expect(publicAppUrl(env())).toBe('http://localhost:3000')
  })

  it('fails loudly in production and only warns in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(() => reportEnvProblems([{ key: 'DATABASE_URL', message: 'is not set' }], true)).toThrow('DATABASE_URL')
      reportEnvProblems([{ key: 'DATABASE_URL', message: 'is not set' }], false)
      expect(warn).toHaveBeenCalledOnce()
      expect(() => reportEnvProblems([], true)).not.toThrow()
    } finally {
      warn.mockRestore()
    }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})
