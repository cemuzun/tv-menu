import type { Context } from 'hono'
import { HttpError } from '../http.js'

export function clientIp(c: Context): string {
  return c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
}

export type RateLimiter = (c: Context, bucket: string, limit: number, windowMs: number) => void

export function createRateLimiter(): RateLimiter {
  const hits = new Map<string, number[]>()
  return (c, bucket, limit, windowMs) => {
    const now = Date.now()
    const key = `${bucket}:${clientIp(c)}`
    const recent = (hits.get(key) ?? []).filter((stamp) => now - stamp < windowMs)
    if (recent.length >= limit) throw new HttpError(429, 'Too many requests. Wait a moment and try again.', 'RATE_LIMIT')
    recent.push(now)
    hits.set(key, recent)
  }
}
