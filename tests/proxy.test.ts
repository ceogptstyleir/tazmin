import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import proxy, { config } from '@/proxy'

function request(path: string, headers: Record<string, string> = {}, method = 'GET') {
  return new NextRequest(`http://localhost:3000${path}`, { method, headers: new Headers(headers) })
}

describe('proxy', () => {
  it('closes the public Better Auth HTTP surface entirely', () => {
    for (const path of [
      '/api/auth',
      '/api/auth/',
      '/api/auth/sign-in/email',
      '/api/auth/sign-up/email',
      '/api/auth/get-session',
    ]) {
      const response = proxy(request(path, {}, 'POST'))
      expect(response.status, path).toBe(404)
    }
    // مسیرهای دیگر API بسته نیستند
    expect(proxy(request('/api/health')).status).toBe(200)
  })

  it('strips a forged internal-call header so clients cannot skip server-side limits', () => {
    const response = proxy(request('/app/sales', { 'x-tazmin-internal': '1', 'x-test-header': 'kept' }))
    expect(response.headers.get('x-middleware-request-x-tazmin-internal')).toBeNull()
    // بقیهٔ هدرهای درخواست حفظ می‌شوند
    expect(response.headers.get('x-middleware-request-x-test-header')).toBe('kept')
  })

  it('issues a fresh nonce and a strict script CSP for every request', () => {
    const first = proxy(request('/app'))
    const second = proxy(request('/app'))

    const nonce = first.headers.get('x-middleware-request-x-nonce')
    expect(nonce).toMatch(/^[A-Za-z0-9+/=]{16,}$/)
    expect(second.headers.get('x-middleware-request-x-nonce')).not.toBe(nonce)

    const csp = first.headers.get('content-security-policy') ?? ''
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}'`)
    const scriptSrc = csp.split(';').find((directive) => directive.trim().startsWith('script-src')) ?? ''
    expect(scriptSrc).not.toContain('unsafe-inline')
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("base-uri 'self'")
    expect(csp).toContain("form-action 'self'")
    expect(csp).not.toContain('http:')
    expect(csp).not.toContain('https:')
  })

  it('covers every route except static assets', () => {
    expect(config.matcher).toHaveLength(1)
    // الگوی path-to-regexp: «/» ابتدای مسیر حذف می‌شود و بقیه با یک lookahead منفی سنجیده می‌شود
    const source = config.matcher[0]!
    const start = source.indexOf('(?!') + 3
    const end = source.lastIndexOf(').*)')
    const pattern = new RegExp(`^(?!${source.slice(start, end)}).*$`)
    const covered = (path: string) => pattern.test(path.replace(/^\//, ''))

    // صفحات و Server Actionها از proxy می‌گذرند
    expect(covered('/')).toBe(true)
    expect(covered('/app/sales/new')).toBe(true)
    expect(covered('/api/auth/sign-in/email')).toBe(true)
    expect(covered('/s/abc')).toBe(true)
    expect(covered('/register')).toBe(true)
    // فایل‌های استاتیک و فونت‌ها خارج هستند
    expect(covered('/_next/static/chunks/main.js')).toBe(false)
    expect(covered('/_next/image')).toBe(false)
    expect(covered('/fonts/iransansx/IRANSansXFaNum-Regular.woff')).toBe(false)
    expect(covered('/favicon.ico')).toBe(false)
  })
})
