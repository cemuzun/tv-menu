import type { Context } from 'hono'
import type { Db } from './db.js'
import type { MediaStore } from './media.js'
import type { AuthToken, Config } from './types.js'

export type Deps = {
  db: Db
  media: MediaStore
  config: Config
  serveAsset?: (request: Request) => Promise<Response | null>
  notify?: (publicId: string, command?: ScreenCommand) => Promise<void>
  live?: (request: Request) => Promise<Response>
}

export type ScreenCommand =
  | { type: 'showCode'; seconds: number }
  | { type: 'credentials'; password: string }

export type AppVars = {
  auth: AuthToken | null
}

export function originOf(c: Context, config: Config): string {
  if (config.publicBaseUrl) return config.publicBaseUrl.replace(/\/$/, '')
  return new URL(c.req.url).origin
}

export function trimBase(url: string): string {
  return url.replace(/\/$/, '')
}

export function manifestUrl(origin: string, publicId: string, config: Config): string {
  if (config.r2PublicBaseUrl) return `${trimBase(config.r2PublicBaseUrl)}/screens/${publicId}/manifest.json`
  return `${origin}/published/screens/${publicId}/manifest.json`
}

export function editUrl(origin: string, publicId: string): string {
  return `${origin}/tv/${publicId}`
}

export function imageUrl(origin: string, storageKey: string, config: Config): string {
  const file = storageKey.replace(/^media\//, '')
  if (config.r2PublicBaseUrl) return `${trimBase(config.r2PublicBaseUrl)}/media/${file}`
  return `${origin}/media/${file}`
}

export function mediaCacheControl(key: string): string {
  if (key.endsWith('manifest.json')) return 'no-cache'
  return 'public, max-age=31536000, immutable'
}
