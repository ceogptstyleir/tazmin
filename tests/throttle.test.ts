import { afterEach, describe, expect, it } from 'vitest'
import { consumeRateLimit, resetRateLimits } from '@/lib/rate-limit'
import { emailKey, throttle } from '@/lib/throttle'
import { AppError, TooManyRequestsError } from '@/lib/errors'

afterEach(() => {
  resetRateLimits()
})

describe('rate limiter', () => {
  it('allows up to the limit inside a window and then refuses', () => {
    expect(consumeRateLimit({ key: 'k1', limit: 2, windowSeconds: 60, now: 1_000 }).allowed).toBe(true)
    expect(consumeRateLimit({ key: 'k1', limit: 2, windowSeconds: 60, now: 2_000 }).allowed).toBe(true)
    const third = consumeRateLimit({ key: 'k1', limit: 2, windowSeconds: 60, now: 3_000 })
    expect(third.allowed).toBe(false)
    expect(third.remaining).toBe(0)
    expect(third.retryAfterSeconds).toBeGreaterThan(0)
  })

  it('reopens a new window after it expires', () => {
    consumeRateLimit({ key: 'k2', limit: 1, windowSeconds: 10, now: 0 })
    expect(consumeRateLimit({ key: 'k2', limit: 1, windowSeconds: 10, now: 5_000 }).allowed).toBe(false)
    expect(consumeRateLimit({ key: 'k2', limit: 1, windowSeconds: 10, now: 10_001 }).allowed).toBe(true)
  })

  it('keeps keys independent so one account cannot lock out another', () => {
    expect(consumeRateLimit({ key: 'login:a', limit: 1, windowSeconds: 60, now: 0 }).allowed).toBe(true)
    expect(consumeRateLimit({ key: 'login:a', limit: 1, windowSeconds: 60, now: 0 }).allowed).toBe(false)
    expect(consumeRateLimit({ key: 'login:b', limit: 1, windowSeconds: 60, now: 0 }).allowed).toBe(true)
  })

  it('rejects invalid limits instead of silently allowing everything', () => {
    expect(() => consumeRateLimit({ key: 'k3', limit: 0, windowSeconds: 60 })).toThrow()
    expect(() => consumeRateLimit({ key: 'k3', limit: 1, windowSeconds: -1 })).toThrow()
  })
})

describe('throttle', () => {
  it('throws a 429 error that is safe to show to the user', () => {
    const key = `login:${emailKey(' User@Example.com ')}`
    expect(() => throttle(key, 2, 60)).not.toThrow()
    expect(() => throttle(key, 2, 60)).not.toThrow()
    let thrown: unknown
    try {
      throttle(key, 2, 60)
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(TooManyRequestsError)
    expect(thrown).toBeInstanceOf(AppError)
    expect((thrown as AppError).status).toBe(429)
    expect((thrown as AppError).message).not.toContain('login:')
  })

  it('normalizes email keys so case or whitespace cannot bypass the limit', () => {
    expect(emailKey('  Ali@Example.COM ')).toBe('ali@example.com')
    expect(emailKey('ali@example.com')).toBe(emailKey('ALI@EXAMPLE.COM'))
  })
})
