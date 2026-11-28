import { CODE_ALPHABET, PBKDF2_ITERATIONS, type AuthToken, type ScreenToken, type UserToken } from './types.js'

const text = new TextEncoder()

export function bytesToB64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export function b64UrlToBytes(value: string): Uint8Array {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '==='.slice((value.length + 3) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function asBuffer(data: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(data.byteLength)
  new Uint8Array(buffer).set(data)
  return buffer
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}

async function hmacRaw(secret: string, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, asBuffer(data))
  return new Uint8Array(sig)
}

async function peppered(password: string, secret: string): Promise<string> {
  const mac = await hmacRaw(secret, text.encode(password))
  return bytesToB64Url(mac)
}

export async function hashPassword(password: string, secret: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const material = await peppered(password, secret)
  const key = await crypto.subtle.importKey('raw', text.encode(material), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: asBuffer(salt), iterations, hash: 'SHA-256' },
    key,
    256,
  )
  return `pbkdf2-sha256$${iterations}$${bytesToB64Url(salt)}$${bytesToB64Url(new Uint8Array(bits))}`
}

export async function verifyPassword(password: string, stored: string, secret: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false
  const iterations = Number(parts[1])
  const saltPart = parts[2]
  const hashPart = parts[3]
  if (!saltPart || !hashPart || !Number.isFinite(iterations) || iterations < 1 || iterations > 1_000_000) return false
  const salt = b64UrlToBytes(saltPart)
  const expected = b64UrlToBytes(hashPart)
  const material = await peppered(password, secret)
  const key = await crypto.subtle.importKey('raw', text.encode(material), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: asBuffer(salt), iterations, hash: 'SHA-256' },
    key,
    256,
  )
  return timingSafeEqual(new Uint8Array(bits), expected)
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', text.encode(value))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function randomToken(bytes = 32): string {
  return bytesToB64Url(crypto.getRandomValues(new Uint8Array(bytes)))
}

export function randomDigits(length = 4): string {
  let out = ''
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    for (const byte of bytes) {
      if (byte >= 250) continue
      out += String(byte % 10)
      if (out.length === length) return out
    }
  }
  return out
}

export function normalizeCode(input: string): string {
  const raw = input.replace(/\D/g, '')
  if (raw.length !== 4) return ''
  return raw
}

async function hmacText(secret: string, value: string): Promise<string> {
  return bytesToB64Url(await hmacRaw(secret, text.encode(value)))
}

export async function signJwt(payload: AuthToken, secret: string): Promise<string> {
  const header = bytesToB64Url(text.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = bytesToB64Url(text.encode(JSON.stringify(payload)))
  const data = `${header}.${body}`
  const sig = await hmacText(secret, data)
  return `${data}.${sig}`
}

export async function verifyJwt(token: string, secret: string): Promise<AuthToken | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, body, sig] = parts
  if (!header || !body || !sig) return null
  const expected = await hmacText(secret, `${header}.${body}`)
  const a = b64UrlToBytes(sig)
  const b = b64UrlToBytes(expected)
  if (!timingSafeEqual(a, b)) return null
  try {
    const json = JSON.parse(new TextDecoder().decode(b64UrlToBytes(body))) as AuthToken
    if (!json || typeof json.exp !== 'number' || json.exp * 1000 < Date.now() - 60_000) return null
    if (json.typ === 'user') return { ...json, branchId: json.branchId ?? null } satisfies UserToken
    if (json.typ === 'screen') return json satisfies ScreenToken
    return null
  } catch {
    return null
  }
}
