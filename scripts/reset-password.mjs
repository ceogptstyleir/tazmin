#!/usr/bin/env node
// بازنشانی رمز عبور یک کاربر از خط فرمان (برای مواقعی که ایمیل/به‌ریابی تنظیم نیست).
// استفاده: node scripts/reset-password.mjs user@example.com
//   یا بدون تعامل:  NEW_PASSWORD=... node scripts/reset-password.mjs user@example.com
//   یا از ورودی:     echo "NewPass12345" | node scripts/reset-password.mjs user@example.com --password-stdin
//
// هش با همان الگوریتم پیش‌فرض Better Auth ساخته می‌شود و همهٔ نشست‌های کاربر پایان می‌یابند.
// رمز هرگز در خروجی چاپ نمی‌شود.

import { createInterface } from 'node:readline'
import { stdin, stdout } from 'node:process'
import { hashPassword } from 'better-auth/crypto'
import { connect, friendlyDbError, loadDotenv, requireDatabaseUrl } from './lib/env.mjs'

const args = process.argv.slice(2)
const email = (args.find((a) => !a.startsWith('--')) ?? '').trim().toLowerCase()
const fromStdin = args.includes('--password-stdin')

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('usage: node scripts/reset-password.mjs <user@example.com>')
  process.exit(1)
}

loadDotenv()
const url = requireDatabaseUrl()

/** همان سیاست رمز برنامه (lib/validation/schemas.ts) */
function validatePassword(password) {
  if (password.length < 10) return 'password must be at least 10 characters'
  if (password.length > 128) return 'password must be at most 128 characters'
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'password must contain letters and digits'
  return null
}

async function readSingleLine() {
  const rl = createInterface({ input: stdin, terminal: false })
  const line = await new Promise((resolve) => rl.once('line', resolve))
  rl.close()
  return String(line ?? '')
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    stdout.write(question)
    stdin.setRawMode(true)
    stdin.resume()
    let buffer = ''
    const finish = () => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.removeListener('data', onData)
      stdout.write('\n')
      resolve(buffer)
    }
    const onData = (chunk) => {
      const char = chunk.toString()
      if (char === '\r' || char === '\n') return finish()
      if (char === '\u0003') {
        stdin.setRawMode(false)
        stdin.pause()
        stdout.write('\n')
        reject(new Error('cancelled'))
        return
      }
      if (char === '\u007f' || char === '\b') buffer = buffer.slice(0, -1)
      else buffer += char
    }
    stdin.on('data', onData)
  })
}

// ترمینال تعاملی: دو بار و بدون نمایش؛ در غیر این صورت از NEW_PASSWORD یا یک خط از ورودی
const interactive =
  !fromStdin && process.env.NEW_PASSWORD === undefined && stdin.isTTY === true && typeof stdin.setRawMode === 'function'

let password
try {
  if (interactive) {
    password = await promptHidden('New password: ')
    const again = await promptHidden('Confirm password: ')
    if (again !== password) {
      console.error('[tazmin] passwords do not match')
      process.exit(1)
    }
  } else {
    password = (process.env.NEW_PASSWORD ?? (await readSingleLine())).replace(/[\r\n]+$/, '')
  }
} catch (error) {
  console.error(`[tazmin] ${error.message}`)
  process.exit(1)
}

const problem = validatePassword(password)
if (problem) {
  console.error(`[tazmin] ${problem}`)
  process.exit(1)
}

const connection = await connect(url)
try {
  const [users] = await connection.query('SELECT id FROM `user` WHERE email = ? LIMIT 1', [email])
  const userId = users[0]?.id
  if (!userId) {
    console.error(`[tazmin] no user found with email ${email}`)
    process.exit(1)
  }

  const hash = await hashPassword(password)
  const [result] = await connection.query(
    "UPDATE `account` SET password = ? WHERE userId = ? AND providerId = 'credential'",
    [hash, userId],
  )
  if (result.affectedRows === 0) {
    console.error('[tazmin] this user has no password account (maybe signed up another way); nothing changed.')
    process.exit(1)
  }

  const [sessions] = await connection.query('DELETE FROM `session` WHERE userId = ?', [userId])
  console.log(`password updated for ${email}; ${sessions.affectedRows} session(s) revoked.`)
} catch (error) {
  console.error(`[tazmin] failed: ${friendlyDbError(error)}`)
  process.exit(1)
} finally {
  await connection.end()
}
