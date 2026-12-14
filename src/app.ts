import type { Context, Hono } from 'hono'
import { Hono as HonoApp } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { getCookie } from 'hono/cookie'
import { normalizeCode, verifyJwt } from './crypto.js'
import type { AppVars, Deps } from './deps.js'
import { HttpError } from './http.js'
import { migrate } from './migrate.js'
import { ANDROID_RELEASE } from './release.js'
import { registerBranches } from './routes/branches.js'
import { registerBusinesses } from './routes/businesses.js'
import { registerMenus } from './routes/menus.js'
import { registerPlayer } from './routes/player.js'
import { createRateLimiter, type RateLimiter } from './routes/rate.js'
import { registerScreens } from './routes/screens.js'
import { registerSession } from './routes/session.js'
import { SCHEMA_SQL } from './schema.js'
import { seed } from './seed.js'

function statements(sql: string): string[] {
  return sql
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
}

async function serveStored(deps: Deps, key: string): Promise<Response> {
  if (!key || key.includes('..') || key.includes('\\') || key.startsWith('/')) {
    throw new HttpError(400, 'Bad path', 'BAD_PATH')
  }
  const stored = await deps.media.get(key)
  if (!stored) throw new HttpError(404, 'Not found', 'NOT_FOUND')
  const body = new ArrayBuffer(stored.data.byteLength)
  new Uint8Array(body).set(stored.data)
  return new Response(body, {
    headers: {
      'content-type': stored.mime,
      'cache-control': stored.cacheControl,
      'access-control-allow-origin': '*',
      'x-content-type-options': 'nosniff',
    },
  })
}

export async function boot(deps: Deps): Promise<void> {
  for (const statement of statements(SCHEMA_SQL)) {
    const sql = statement.endsWith(';') ? statement : `${statement};`
    await deps.db.exec(sql)
  }
  await migrate(deps.db)
  await seed(deps)
}

export function createApp(deps: Deps, options?: { limit?: RateLimiter; boot?: boolean }): Hono<{ Variables: AppVars }> {
  const app = new HonoApp<{ Variables: AppVars }>()
  const limit = options?.limit ?? createRateLimiter()
  const runBoot = options?.boot !== false
  let ready: Promise<void> | null = null

  app.use('*', async (c, next) => {
    if (runBoot) {
      if (!ready) {
        ready = boot(deps).catch((error: unknown) => {
          ready = null
          throw error
        })
      }
      await ready
    }
    if (c.req.header('upgrade')?.toLowerCase() === 'websocket') {
      await next()
      return
    }
    const header = c.req.header('authorization') ?? ''
    let jwt: string | null = null
    if (header.startsWith('Bearer ')) jwt = header.slice('Bearer '.length).trim()
    else if (!header.startsWith('Device ')) jwt = getCookie(c, 'vitrin_session') ?? null
    c.set('auth', jwt ? await verifyJwt(jwt, deps.config.jwtSecret) : null)
    await next()
    c.header('Access-Control-Allow-Origin', '*')
    c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    c.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
  })

  app.options('*', (c) => c.body(null, 204))
  app.get('/api/health', (c) => c.json({ ok: true, service: 'vitrin' }))

  app.get('/apk', (c) => c.redirect(ANDROID_RELEASE.apkDownloadUrl, 302))

  app.get('/api/app/version', (c) => {
    const origin = new URL(c.req.url).origin
    return c.json({
      versionCode: ANDROID_RELEASE.versionCode,
      versionName: ANDROID_RELEASE.versionName,
      apkUrl: `${origin}/apk`,
      wgtUrl: ANDROID_RELEASE.wgtDownloadUrl,
    })
  })

  app.get('/api/live/:publicId', async (c) => {
    const publicId = normalizeCode(c.req.param('publicId'))
    if (!publicId) throw new HttpError(400, 'publicId is required', 'BAD_FIELD')
    if (!deps.live) throw new HttpError(404, 'Live updates are not configured', 'NOT_FOUND')
    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') {
      throw new HttpError(426, 'Expected a WebSocket', 'UPGRADE')
    }
    return deps.live(c.req.raw)
  })

  registerSession(app, deps, limit)
  registerBranches(app, deps)
  registerPlayer(app, deps, limit)
  registerScreens(app, deps)
  registerMenus(app, deps)
  registerBusinesses(app, deps)

  app.get('/published/*', (c) => serveStored(deps, c.req.path.replace(/^\/published\//, '')))
  app.get('/media/*', (c) => serveStored(deps, `media/${c.req.path.replace(/^\/media\//, '')}`))

  app.notFound(async (c) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
      const asset = await lookupAsset(deps, c)
      if (asset) return asset
    }
    return c.json({ error: 'Not found', code: 'NOT_FOUND' }, 404)
  })

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: err.message, code: err.code }, err.status as ContentfulStatusCode)
    }
    const message = err instanceof Error ? err.message : 'error'
    console.log(JSON.stringify({ level: 'error', msg: message }))
    return c.json({ error: 'Internal error', code: 'INTERNAL' }, 500)
  })

  return app
}

async function lookupAsset(deps: Deps, c: Context): Promise<Response | null> {
  if (!deps.serveAsset) return null
  const direct = await deps.serveAsset(c.req.raw)
  if (direct) return direct
  const path = c.req.path
  if (path.startsWith('/api') || path.startsWith('/media') || path.startsWith('/published') || path.startsWith('/play')) {
    return null
  }
  const indexUrl = new URL('/index.html', c.req.url)
  return deps.serveAsset(new Request(indexUrl, { headers: c.req.raw.headers }))
}
