import 'server-only'

/**
 * پیکربندی محیط: خواندن و اعتبارسنجی متغیرها در یک‌جا.
 * اعتبارسنجی «تنبل» است (اولین استفاده از احراز هویت) تا ساخت پروژه بدون env کامل ممکن بماند.
 */

/** مقادیر نمونه و پیش‌فرضی که در فایل‌های نمونه آمده‌اند و هرگز نباید در محیط واقعی استفاده شوند */
const INSECURE_SECRETS = new Set([
  'یک-رشته-تصادفی-طولانی-حداقل-۳۲-کاراکتر',
  'better-auth-secret-12345678901234567890',
  'better-auth-secret-123456789',
])

export type RegistrationMode = 'open' | 'invite'

export type EnvProblem = { key: string; message: string }

export function findEnvProblems(env: Record<string, string | undefined> = process.env): EnvProblem[] {
  const problems: EnvProblem[] = []

  const secret = (env.BETTER_AUTH_SECRET ?? '').trim()
  if (!secret) problems.push({ key: 'BETTER_AUTH_SECRET', message: 'is not set' })
  else if (INSECURE_SECRETS.has(secret)) {
    problems.push({
      key: 'BETTER_AUTH_SECRET',
      message: 'is the example/default value; generate a random secret (openssl rand -base64 48)',
    })
  } else if (secret.length < 32) {
    problems.push({ key: 'BETTER_AUTH_SECRET', message: 'must be at least 32 characters' })
  }

  if (!env.DATABASE_URL) problems.push({ key: 'DATABASE_URL', message: 'is not set' })

  const mode = env.REGISTRATION_MODE ?? 'open'
  if (mode !== 'open' && mode !== 'invite') {
    problems.push({ key: 'REGISTRATION_MODE', message: "must be 'open' or 'invite'" })
  }

  return problems
}

/** open = هر کسی می‌تواند ثبت‌نام کند؛ invite = فقط با لینک دعوت */
export function registrationMode(env: Record<string, string | undefined> = process.env): RegistrationMode {
  return env.REGISTRATION_MODE === 'invite' ? 'invite' : 'open'
}

/**
 * پراکسی‌های معتبر (IP یا CIDR با کاما) که هدرهای IP از آن‌ها پذیرفته می‌شود.
 * پشت nginx/traefik مقدار آن را روی آدرس پراکسی تنظیم کنید تا محدودسازی نرخِ مبتنی بر IP درست کار کند.
 */
export function trustedProxies(env: Record<string, string | undefined> = process.env): string[] {
  return (env.TRUSTED_PROXIES ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
}

let checked = false

/** آدرس عمومی برنامه (بدون اسلش انتهایی) — برای ساخت لینک دعوت و لینک اشتراک */
export function publicAppUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.BETTER_AUTH_URL ?? env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
}

/**
 * تشخیص IP کلاینت — هم برای محدودسازی نرخ Better Auth و هم lib/throttle تا هر دو یک IP ببینند.
 * بدون TRUSTED_PROXIES فقط هدر تک‌مقداری پذیرفته می‌شود؛ با آن، زنجیرهٔ forwarded از سمت راست
 * تا اولین hop نامعتبر جدا می‌شود.
 */
export function authIpOptions(env: Record<string, string | undefined> = process.env): {
  advanced: { ipAddress: { ipAddressHeaders: string[]; trustedProxies?: string[] } }
} {
  const proxies = trustedProxies(env)
  return {
    advanced: {
      ipAddress: {
        ipAddressHeaders: ['x-forwarded-for', 'cf-connecting-ip'],
        // بدون پراکسی معتبر، هدرهای چندمقداری نادیده گرفته می‌شوند تا جعل آسان نباشد
        ...(proxies.length > 0 ? { trustedProxies: proxies } : {}),
      },
    },
  }
}

/**
 * بار اولی که احراز هویت استفاده می‌شود اجرا می‌شود: در تولید با secret نمونه/ناقص هیچ درخواستی
 * پردازش نمی‌شود؛ در توسعه فقط هشدار داده می‌شود.
 */
export function assertEnvConfigured(env: Record<string, string | undefined> = process.env): void {
  if (checked) return
  checked = true
  reportEnvProblems(findEnvProblems(env), env.NODE_ENV === 'production')
}

export function reportEnvProblems(problems: readonly EnvProblem[], fail: boolean): void {
  if (problems.length === 0) return
  const detail = problems.map((p) => `${p.key} ${p.message}`).join('; ')
  if (fail) throw new Error(`[tazmin] invalid environment: ${detail}`)
  console.warn(`[tazmin] environment warning: ${detail}`)
}
