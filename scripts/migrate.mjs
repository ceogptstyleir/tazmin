#!/usr/bin/env node
// اجرای مهاجرت‌های Drizzle روی دیتابیس پروژه.
// استفاده: node scripts/migrate.mjs [--fix-charset]
// متغیرها: DATABASE_URL (از محیط، .env.local یا .env)
//
// کارهایی که drizzle-kit migrate انجام نمی‌دهد و اینجا انجام می‌شود:
//  - ساخت پایگاه داده با utf8mb4 اگر وجود نداشته باشد
//  - هشدار برای نسخهٔ قدیمی MySQL/MariaDB
//  - ساخت جدول‌ها با InnoDB + utf8mb4 مستقل از پیش‌فرض‌های سرور
//  - بررسی موتور/صفحه‌کد همهٔ جدول‌ها و اصلاح با --fix-charset

import { join } from 'node:path'
import mysql from 'mysql2/promise'
import { drizzle } from 'drizzle-orm/mysql2'
import { migrate } from 'drizzle-orm/mysql2/migrator'
import {
  databaseNameOf,
  friendlyDbError,
  loadDotenv,
  projectRoot,
  redactUrl,
  requireDatabaseUrl,
  serverUrlOf,
} from './lib/env.mjs'

const fixCharset = process.argv.includes('--fix-charset')
loadDotenv()
const url = requireDatabaseUrl()
const databaseName = databaseNameOf(url)

/** برقراری اتصال؛ اگر پایگاه داده وجود ندارد آن را با utf8mb4 می‌سازد */
async function openDatabase() {
  try {
    return await mysql.createConnection({ uri: url })
  } catch (error) {
    if (error?.code !== 'ER_BAD_DB_ERROR') {
      console.error(`[tazmin] ${friendlyDbError(error)}`)
      process.exit(1)
    }
    console.log(`database "${databaseName}" not found — creating with utf8mb4…`)
    let server
    try {
      server = await mysql.createConnection({ uri: serverUrlOf(url) })
    } catch (serverError) {
      console.error(`[tazmin] ${friendlyDbError(serverError)}`)
      process.exit(1)
    }
    try {
      await server.query(
        `CREATE DATABASE IF NOT EXISTS \`${databaseName.replace(/`/g, '``')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      )
    } catch (createError) {
      console.error(
        `[tazmin] could not create database: ${friendlyDbError(createError)}\n` +
          'Create it manually (or grant CREATE): CREATE DATABASE `' +
          databaseName +
          '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      )
      process.exit(1)
    } finally {
      await server.end()
    }
    return mysql.createConnection({ uri: url })
  }
}

/** نسخهٔ سرور: MySQL ≥ 8.0 یا MariaDB ≥ 10.5 پشتیبانی می‌شود */
async function checkServerVersion(connection) {
  const [[row]] = await connection.query('SELECT VERSION() AS version')
  const version = String(row.version)
  const isMaria = /mariadb/i.test(version)
  const match = version.match(/(\d+)\.(\d+)\.(\d+)/)
  const [major = 0, minor = 0] = match ? match.slice(1).map(Number) : []
  const ok = isMaria ? major > 10 || (major === 10 && minor >= 5) : major >= 8
  console.log(`server: ${version}${ok ? '' : '  (not supported)'}`)
  if (!ok) {
    console.warn(
      '[tazmin] warning: this version is not supported. Use MySQL 8.0+ or MariaDB 10.5+ ' +
        '(older servers lack utf8mb4 defaults and the enum/JSON behaviour this app relies on).',
    )
  }
}

const connection = await openDatabase()
try {
  await checkServerVersion(connection)
  console.log(`target: ${redactUrl(url)}`)

  // پیش‌فرض‌های همین نشست: جدول‌های تازه مستقل از تنظیمات سرور InnoDB/utf8mb4 ساخته می‌شوند
  await connection.query('SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci')
  await connection.query(
    "SET SESSION character_set_server = 'utf8mb4', collation_server = 'utf8mb4_unicode_ci', default_storage_engine = 'InnoDB'",
  )

  await migrate(drizzle(connection), { migrationsFolder: join(projectRoot, 'drizzle') })
  console.log('database is up to date')

  const [tables] = await connection.query(
    "SELECT TABLE_NAME AS name, ENGINE AS engine, TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'",
  )
  const bad = tables.filter((t) => t.engine !== 'InnoDB' || !String(t.collation).startsWith('utf8mb4'))
  if (bad.length === 0) {
    console.log(`checked ${tables.length} tables: InnoDB + utf8mb4 ✓`)
  } else {
    console.warn(`[tazmin] ${bad.length} table(s) are not InnoDB/utf8mb4:`)
    for (const t of bad) console.warn(`  - ${t.name} (${t.engine}, ${t.collation})`)
    if (!fixCharset) {
      console.warn('run with --fix-charset to convert them (locks tables briefly; take a backup first).')
    } else {
      for (const t of bad) {
        await connection.query(
          `ALTER TABLE \`${t.name.replace(/`/g, '``')}\` ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
        )
        console.log(`  converted ${t.name}`)
      }
    }
  }
} catch (error) {
  console.error(`[tazmin] migration failed: ${error?.message ?? error}`)
  process.exitCode = 1
} finally {
  await connection.end()
}
