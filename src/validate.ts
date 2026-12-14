import { HttpError } from './http.js'
import type { Fit, MenuMode, Orientation } from './types.js'

export function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Expected a JSON object', 'BAD_JSON')
  }
  return value as Record<string, unknown>
}

export function requiredString(body: Record<string, unknown>, key: string, max: number, min = 1): string {
  const value = body[key]
  if (typeof value !== 'string') throw new HttpError(400, `${key} is required`, 'BAD_FIELD')
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max) {
    throw new HttpError(400, `${key} length is invalid`, 'BAD_FIELD')
  }
  return trimmed
}

export function optionalString(body: Record<string, unknown>, key: string, max: number): string | undefined {
  if (body[key] === undefined) return undefined
  return requiredString(body, key, max, 0)
}

export function emailOf(body: Record<string, unknown>): string {
  const email = requiredString(body, 'email', 120).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Invalid email', 'BAD_EMAIL')
  return email
}

export function userPassword(body: Record<string, unknown>, key = 'password'): string {
  const value = body[key]
  if (typeof value !== 'string' || value.length < 8 || value.length > 200) {
    throw new HttpError(400, 'Password must be at least 8 characters', 'BAD_PASSWORD')
  }
  return value
}

export function colorOf(body: Record<string, unknown>, key: string): string | undefined {
  if (body[key] === undefined) return undefined
  const value = requiredString(body, key, 7)
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new HttpError(400, `${key} must be a #rrggbb color`, 'BAD_COLOR')
  return value.toLowerCase()
}

export function modeOf(value: unknown): MenuMode {
  if (value === 'IMAGES' || value === 'TEMPLATE') return value
  throw new HttpError(400, 'mode must be IMAGES or TEMPLATE', 'BAD_MODE')
}

export function orientationOf(value: unknown): Orientation {
  if (value === 'landscape' || value === 'portrait') return value
  throw new HttpError(400, 'orientation must be landscape or portrait', 'BAD_ORIENTATION')
}

export function fitOf(value: unknown): Fit {
  if (value === 'contain' || value === 'cover') return value
  throw new HttpError(400, 'fit must be contain or cover', 'BAD_FIT')
}

export function intervalOf(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n) || n < 3 || n > 600) {
    throw new HttpError(400, 'slideshow interval must be 3–600 seconds', 'BAD_INTERVAL')
  }
  return n
}

export function screenIntervalOf(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n) || n < 3 || n > 300) {
    throw new HttpError(400, 'slideshow interval must be 3–300 seconds', 'BAD_INTERVAL')
  }
  return n
}

export function priceToCents(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value < 0 || value > 1_000_000) throw new HttpError(400, 'Invalid price', 'BAD_PRICE')
    return Math.round(value * 100)
  }
  if (typeof value !== 'string') throw new HttpError(400, 'Invalid price', 'BAD_PRICE')
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.')
  const n = Number(normalized)
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new HttpError(400, 'Invalid price', 'BAD_PRICE')
  return Math.round(n * 100)
}

export function boolOf(value: unknown, fallback?: boolean): boolean {
  if (value === undefined && fallback !== undefined) return fallback
  if (value === true || value === 1 || value === 'true') return true
  if (value === false || value === 0 || value === 'false') return false
  throw new HttpError(400, 'Expected a boolean', 'BAD_FIELD')
}

export function slugify(name: string): string {
  const replaced = name
    .replaceAll('İ', 'I')
    .replaceAll('I', 'i')
    .replaceAll('ı', 'i')
    .replaceAll('Ç', 'c')
    .replaceAll('ç', 'c')
    .replaceAll('Ğ', 'g')
    .replaceAll('ğ', 'g')
    .replaceAll('Ö', 'o')
    .replaceAll('ö', 'o')
    .replaceAll('Ş', 's')
    .replaceAll('ş', 's')
    .replaceAll('Ü', 'u')
    .replaceAll('ü', 'u')
    .toLowerCase()
  const slug = replaced.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
  return slug || 'isletme'
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

export function sniffImage(data: Uint8Array): { mime: string; ext: string } {
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' }
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' }
  }
  if (data.length >= 6 && data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) {
    return { mime: 'image/gif', ext: 'gif' }
  }
  if (
    data.length >= 12 &&
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' }
  }
  throw new HttpError(400, 'Upload a PNG, JPEG, WEBP, or GIF', 'BAD_IMAGE')
}

export function extForMime(mime: string): string {
  const ext = MIME_EXT[mime]
  if (!ext) throw new HttpError(400, 'Unsupported image type', 'BAD_IMAGE')
  return ext
}
