import type { Config } from './types.js'

function intEnv(value: string | undefined, fallback: number): number {
  if (!value) return fallback
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1000) return fallback
  return Math.floor(n)
}

export function configFromEnv(env: Record<string, string | undefined>): Config {
  const jwtSecret = env.JWT_SECRET?.trim() || ''
  if (!jwtSecret) throw new Error('JWT_SECRET is required')
  return {
    jwtSecret,
    superAdminEmail: (env.SUPER_ADMIN_EMAIL || 'cem@vitrin.local').trim().toLowerCase(),
    superAdminPassword: env.SUPER_ADMIN_PASSWORD?.trim() || null,
    superAdminName: (env.SUPER_ADMIN_NAME || 'Cem').trim() || 'Cem',
    seedDemo: env.SEED_DEMO === 'true',
    publicBaseUrl: env.PUBLIC_BASE_URL?.trim() || null,
    r2PublicBaseUrl: env.R2_PUBLIC_BASE_URL?.trim() || null,
    pollIntervalMs: intEnv(env.POLL_INTERVAL_MS, 5000),
    heartbeatMs: intEnv(env.HEARTBEAT_MS, 45_000),
    cookieSecure: env.COOKIE_SECURE === 'true',
  }
}

export function loadDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}
