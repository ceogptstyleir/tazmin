import { NextResponse } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

/**
 * بررسی سلامت سرویس و اتصال دیتابیس — برای مانیتورینگ و load balancer.
 * خروجی عمداً حداقلی است: هیچ اطلاعاتی دربارهٔ نسخه، زمان سرور یا جزئیات خطای دیتابیس منتشر نمی‌شود.
 */
export async function GET() {
  try {
    await db.execute(sql`SELECT 1`)
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
