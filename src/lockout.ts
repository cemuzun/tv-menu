import type { Context } from 'hono'
import { verifyPassword } from './crypto.js'
import type { Db } from './db.js'
import type { Deps } from './deps.js'
import { HttpError } from './http.js'
import { clientIp } from './routes/rate.js'
import type { ScreenRow } from './types.js'

const MAX_FAILS = 5
const LOCK_MS = 15 * 60 * 1000

type Guard = { failures: number; locked_until: string | null }

function pairs(publicId: string, ip: string): Array<['screen' | 'ip', string]> {
  const keys: Array<['screen' | 'ip', string]> = [['ip', ip]]
  if (publicId) keys.unshift(['screen', publicId])
  return keys
}

async function readGuard(db: Db, scope: string, subject: string): Promise<Guard | undefined> {
  return db.get<Guard>('SELECT failures, locked_until FROM login_guards WHERE scope = ? AND subject = ?', [
    scope,
    subject,
  ])
}

export async function assertUnlocked(db: Db, publicId: string, ip: string): Promise<void> {
  const now = Date.now()
  for (const [scope, subject] of pairs(publicId, ip)) {
    const row = await readGuard(db, scope, subject)
    if (!row?.locked_until) continue
    const until = Date.parse(row.locked_until)
    if (Number.isFinite(until) && until > now) {
      throw new HttpError(429, 'Too many tries. Locked for 15 minutes.', 'LOCKED')
    }
    if (Number.isFinite(until) && until <= now) {
      await db.run('UPDATE login_guards SET failures = 0, locked_until = NULL, updated_at = ? WHERE scope = ? AND subject = ?', [
        new Date(now).toISOString(),
        scope,
        subject,
      ])
    }
  }
}

async function bump(db: Db, scope: string, subject: string): Promise<void> {
  const now = new Date().toISOString()
  const row = await readGuard(db, scope, subject)
  const failures = (row?.failures ?? 0) + 1
  const locked = failures >= MAX_FAILS ? new Date(Date.now() + LOCK_MS).toISOString() : null
  if (!row) {
    await db.run(
      'INSERT INTO login_guards (scope, subject, failures, locked_until, updated_at) VALUES (?, ?, ?, ?, ?)',
      [scope, subject, failures, locked, now],
    )
    return
  }
  await db.run('UPDATE login_guards SET failures = ?, locked_until = ?, updated_at = ? WHERE scope = ? AND subject = ?', [
    failures,
    locked,
    now,
    scope,
    subject,
  ])
}

export async function recordFailure(db: Db, publicId: string, ip: string): Promise<void> {
  for (const [scope, subject] of pairs(publicId, ip)) await bump(db, scope, subject)
}

export async function recordSuccess(db: Db, publicId: string, ip: string): Promise<void> {
  for (const [scope, subject] of pairs(publicId, ip)) {
    await db.run('DELETE FROM login_guards WHERE scope = ? AND subject = ?', [scope, subject])
  }
}

export async function guardScreenPassword(c: Context, deps: Deps, publicId: string, password: string): Promise<ScreenRow> {
  const ip = clientIp(c)
  await assertUnlocked(deps.db, publicId, ip)
  const screen = publicId
    ? await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE public_id = ?', [publicId])
    : undefined
  const digits = /^\d{4}$/.test(password)
  const ok = screen && digits ? await verifyPassword(password, screen.password_hash, deps.config.jwtSecret) : false
  if (!screen || !ok) {
    await recordFailure(deps.db, publicId, ip)
    throw new HttpError(401, 'Screen ID or password is wrong', 'BAD_LOGIN')
  }
  await recordSuccess(deps.db, publicId, ip)
  return screen
}
