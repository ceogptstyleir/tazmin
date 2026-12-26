// ابزار مشترک اسکریپت‌های خط فرمان (خارج از باندل Next): بارگذاری env و اتصال به دیتابیس.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

export const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** متغیرهای .env.local و .env را بارگذاری می‌کند بدون اینکه مقدارهای موجود در محیط را بازنویسی کند */
export function loadDotenv() {
  for (const name of ['.env.local', '.env']) {
    let raw
    try {
      raw = readFileSync(join(projectRoot, name), 'utf8')
    } catch {
      continue
    }
    for (const line of raw.split('\n')) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
      const key = match?.[1]
      const value = match?.[2]
      if (key && value !== undefined && process.env[key] === undefined) {
        process.env[key] = value.trim().replace(/^["']|["']$/g, '')
      }
    }
  }
}

export function requireDatabaseUrl() {
  const url = process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_URL is not set (checked environment, .env.local and .env)')
    process.exit(1)
  }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'mysql:') throw new Error('protocol')
    if (!parsed.pathname || parsed.pathname === '/') throw new Error('database name')
    return url
  } catch {
    console.error('DATABASE_URL must look like mysql://USER:PASSWORD@HOST:3306/DATABASE_NAME')
    process.exit(1)
  }
}

/** آدرس اتصال بدون افشای رمز — برای لاگ */
export function redactUrl(url) {
  try {
    const parsed = new URL(url)
    if (parsed.password) parsed.password = '****'
    return parsed.toString()
  } catch {
    return '(invalid url)'
  }
}

/** پیام واضح برای خطاهای رایج اتصال */
export function friendlyDbError(error) {
  const code = error?.code ?? error?.errno
  if (code === 'ECONNREFUSED') return 'اتصال رد شد: دیتابیس روشن نیست یا HOST/PORT اشتباه است.'
  if (code === 'ENOTFOUND') return 'میزبان دیتابیس پیدا نشد: HOST را بررسی کنید.'
  if (code === 'ER_ACCESS_DENIED_ERROR' || code === 1045) return 'دسترسی رد شد: نام کاربری یا رمز دیتابیس اشتباه است.'
  if (code === 'ER_BAD_DB_ERROR' || code === 1049) return 'پایگاه داده وجود ندارد.'
  if (code === 'ER_DBACCESS_DENIED_ERROR' || code === 1044) return 'این کاربر به پایگاه داده دسترسی ندارد.'
  return error?.message ? String(error.message) : 'خطای ناشناختهٔ اتصال به دیتابیس'
}

export async function connect(url, options = {}) {
  try {
    return await mysql.createConnection({ uri: url, ...options })
  } catch (error) {
    console.error(`[tazmin] ${friendlyDbError(error)}`)
    process.exit(1)
  }
}

/** شناسهٔ پایگاه داده از URL */
export function databaseNameOf(url) {
  return decodeURIComponent(new URL(url).pathname.slice(1))
}

/** آدرس همان سرور بدون نام پایگاه داده (برای CREATE DATABASE) */
export function serverUrlOf(url) {
  const parsed = new URL(url)
  parsed.pathname = '/'
  return parsed.toString()
}
