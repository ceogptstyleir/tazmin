#!/usr/bin/env node
// پشتیبان‌گیری از دیتابیس به صورت SQL gzip‌شده.
// استفاده: node scripts/backup.mjs [--out <file.sql.gz>]
// متغیرها: DATABASE_URL (از محیط، .env.local یا .env)، MYSQLDUMP_PATH (اختیاری)
//
// اگر mysqldump روی سیستم باشد از آن استفاده می‌شود؛ در غیر این صورت یک dump کامل
// (DDL + INSERT، با snapshot سازگار روی InnoDB) در خود اسکریپت ساخته می‌شود.
// بازگردانی:  gunzip -c <file.sql.gz> | mysql -u USER -p DATABASE
//
// فایل پشتیبان شامل همهٔ داده‌ها از جمله هش رمزها است؛ آن را مثل خود دیتابیس محرمانه نگه دارید
// و در مخزن کد قرار ندهید (پوشهٔ .db-backups در .gitignore است).

import { spawn, spawnSync } from 'node:child_process'
import { createGzip } from 'node:zlib'
import { mkdirSync, createWriteStream, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import mysql from 'mysql2'
import { connect, databaseNameOf, loadDotenv, projectRoot, redactUrl, requireDatabaseUrl } from './lib/env.mjs'

loadDotenv()
const url = requireDatabaseUrl()
const databaseName = databaseNameOf(url)

const outIndex = process.argv.indexOf('--out')
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const outFile = resolve(
  outIndex > 0 && process.argv[outIndex + 1]
    ? process.argv[outIndex + 1]
    : join(projectRoot, '.db-backups', `${databaseName}-${stamp}.sql.gz`),
)

function quote(name) {
  return `\`${String(name).replace(/`/g, '``')}\``
}

/** مقدار JSON خوانده‌شده از دیتابیس (object یا array؛ نه Buffer/Date) */
function isJsonValue(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Buffer.isBuffer(value) &&
    !(value instanceof Date) &&
    !ArrayBuffer.isView(value)
  )
}

/* ────────────────────────── مسیر ۱: mysqldump ────────────────────────── */

function dumpWithMysqldump() {
  const binary = process.env.MYSQLDUMP_PATH || 'mysqldump'
  const probe = spawnSync(binary, ['--version'], { encoding: 'utf8' })
  if (probe.error || probe.status !== 0) return false
  const versionText = probe.stdout || ''

  const parsed = new URL(url)
  // رمز از طریق متغیر محیط به mysqldump می‌رسد تا در فهرست پردازش‌ها دیده نشود
  const env = { ...process.env, MYSQL_PWD: decodeURIComponent(parsed.password) }
  const args = [
    '--single-transaction',
    '--quick',
    '--no-tablespaces',
    '--routines',
    '--triggers',
    '--default-character-set=utf8mb4',
    // mysqldump نسخهٔ ۸ در برابر MariaDB بدون این گزینه با خطای COLUMN_STATISTICS متوقف می‌شود
    ...(!/mariadb/i.test(versionText) && /\b[89]\.\d+\.\d+/.test(versionText) ? ['--column-statistics=0'] : []),
    '--host',
    parsed.hostname,
    '--port',
    parsed.port || '3306',
    '--user',
    decodeURIComponent(parsed.username),
    databaseName,
  ]
  mkdirSync(dirname(outFile), { recursive: true })
  const out = createWriteStream(outFile)
  const child = spawn(binary, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  return pipeline(child.stdout, createGzip({ level: 9 }), out).then(
    () => true,
    () => {
      process.stderr.write(
        `[tazmin] mysqldump failed (${stderr.trim() || 'unknown error'}); using built-in dump instead.\n`,
      )
      return false
    },
  )
}

/* ────────────────────────── مسیر ۲: dump داخلی ────────────────────────── */

async function dumpWithNode(connection) {
  // snapshot سازگار از همهٔ جدول‌های InnoDB (نمایندهٔ یک لحظه، نه جدول‌به‌جدول)
  await connection.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ')
  await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT')

  const [tables] = await connection.query(
    "SELECT TABLE_SCHEMA AS schemaName, TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
  )

  const lines = []
  let rowsTotal = 0
  lines.push('-- tazmin backup (built-in dumper)')
  lines.push(`-- database: ${databaseName}`)
  lines.push(`-- created: ${new Date().toISOString()}`)
  lines.push(
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS=0;',
    'SET UNIQUE_CHECKS=0;',
    'SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";',
    '',
  )

  for (const table of tables) {
    const name = quote(table.name)
    const [ddlRows] = await connection.query(`SHOW CREATE TABLE ${name}`)
    lines.push(`-- table ${table.name}`)
    lines.push(`${ddlRows[0]['Create Table']};`)

    const [columns] = await connection.query(
      'SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
      [table.name],
    )
    const columnList = columns.map((c) => quote(c.name)).join(', ')

    const [rows] = await connection.query(`SELECT * FROM ${name}`)
    rowsTotal += rows.length
    for (const row of rows) {
      const values = columns.map((column) => {
        const value = row[column.name]
        // ستون JSON (در MariaDB LONGTEXT با مقدار JSON) به‌صورت object برمی‌گردد؛ escape سادهٔ آن
        // به شکل `key` = value (نامعتبر) تبدیل می‌شود، پس همیشه JSON سریال می‌شود
        if (isJsonValue(value)) return mysql.escape(JSON.stringify(value))
        return mysql.escape(value)
      })
      lines.push(`INSERT INTO ${name} (${columnList}) VALUES (${values.join(',')});`)
    }
    lines.push('')
  }

  lines.push('SET UNIQUE_CHECKS=1;', 'SET FOREIGN_KEY_CHECKS=1;')
  await connection.rollback()
  return { text: lines.join('\n') + '\n', tables: tables.length, rows: rowsTotal }
}

/* ────────────────────────── اجرا ────────────────────────── */

console.log(`source: ${redactUrl(url)}`)
let usedMysqldump = false
try {
  usedMysqldump = await dumpWithMysqldump()
} catch {
  usedMysqldump = false
}

if (!usedMysqldump) {
  // dateStrings: مقادیر تاریخ بدون تبدیل منطقهٔ زمانی، عیناً بازگردانی می‌شوند
  const connection = await connect(url, { dateStrings: true })
  try {
    const { text, tables, rows } = await dumpWithNode(connection)
    mkdirSync(dirname(outFile), { recursive: true })
    await pipeline(
      (async function* () {
        yield Buffer.from(text, 'utf8')
      })(),
      createGzip({ level: 9 }),
      createWriteStream(outFile),
    )
    console.log(`dumped ${tables} tables / ${rows} rows (built-in dumper)`)
  } finally {
    await connection.end()
  }
}

const size = statSync(outFile).size
console.log(`backup written: ${outFile} (${(size / 1024).toFixed(1)} KB${usedMysqldump ? ', mysqldump' : ''})`)
if (size < 1024) {
  console.warn('[tazmin] warning: backup is unusually small — check that DATABASE_URL points to the right database.')
}
process.exit(0)
