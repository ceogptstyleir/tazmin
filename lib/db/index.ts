import 'server-only'
import { drizzle } from 'drizzle-orm/mysql2'
import mysql from 'mysql2/promise'
import * as schema from './schema'

/**
 * اتصال MySQL با استخر اتصال. Pool روی globalThis کش می‌شود تا hot-reload
 * توسعه، اتصال‌ها را تکرار نکند.
 */
const globalForDb = globalThis as unknown as { tazminPool?: mysql.Pool }

function createPool(): mysql.Pool {
  const uri = process.env.DATABASE_URL
  if (!uri) {
    throw new Error('DATABASE_URL is not configured')
  }
  return mysql.createPool({
    uri,
    waitForConnections: true,
    connectionLimit: 10,
    enableKeepAlive: true,
    // همهٔ تاریخ‌ها/ساعت‌ها UTC ذخیره و خوانده شوند؛ نمایش با منطقهٔ تهران انجام می‌شود
    timezone: 'Z',
    charset: 'utf8mb4_unicode_ci',
  })
}

const globalPool = globalForDb.tazminPool ?? createPool()
if (process.env.NODE_ENV !== 'production') globalForDb.tazminPool = globalPool

export const pool = globalPool
export const db = drizzle(pool, { schema, mode: 'default' })

/** نوع تراکنش دیتابیس — همهٔ سرویس‌های مالی داخل تراکنش اجرا می‌شوند */
export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type DbOrTx = typeof db | DbTx
