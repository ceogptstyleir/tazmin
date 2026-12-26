#!/usr/bin/env node
// اجرای مهاجرت‌های Drizzle روی دیتابیس پروژه.
// استفاده: node scripts/migrate.mjs
// متغیرها: DATABASE_URL (از محیط، .env.local یا .env)

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { drizzle } from 'drizzle-orm/mysql2'
import { migrate } from 'drizzle-orm/mysql2/migrator'

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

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

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set (checked environment, .env.local and .env)')
  process.exit(1)
}

const connection = await mysql.createConnection(process.env.DATABASE_URL)
try {
  await migrate(drizzle(connection), { migrationsFolder: join(projectRoot, 'drizzle') })
  console.log('database is up to date')
} finally {
  await connection.end()
}
