import type { Context, Hono } from 'hono'
import { hashPassword, normalizeCode, randomDigits, randomToken, sha256Hex } from '../crypto.js'
import { editUrl, manifestUrl, originOf, type AppVars, type Deps } from '../deps.js'
import { HttpError } from '../http.js'
import { publishRemoved, publishScreenById } from '../publish.js'
import { qrSvg } from '../qr.js'
import { SEEN_WRITE_INTERVAL_MS, type MenuImageRow, type ScreenRow } from '../types.js'
import type { RateLimiter } from './rate.js'

async function screenFromDevice(c: Context, deps: Deps): Promise<ScreenRow> {
  const header = c.req.header('authorization') ?? ''
  if (!header.startsWith('Device ')) throw new HttpError(401, 'Device token required', 'UNAUTHORIZED')
  const token = header.slice('Device '.length).trim()
  if (token.length < 20) throw new HttpError(401, 'Device token required', 'UNAUTHORIZED')
  const screen = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE device_token_hash = ?', [
    await sha256Hex(token),
  ])
  if (!screen) throw new HttpError(401, 'Unknown screen', 'UNAUTHORIZED')
  return screen
}

async function uniquePublicId(deps: Deps): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const code = randomDigits(4)
    const existing = await deps.db.get<{ id: string }>('SELECT id FROM screens WHERE public_id = ?', [code])
    if (!existing) return code
  }
  throw new HttpError(500, 'Could not allocate a screen id', 'ID_EXHAUSTED')
}

export function registerPlayer(app: Hono<{ Variables: AppVars }>, deps: Deps, limit: RateLimiter): void {
  app.post('/api/player/bootstrap', async (c) => {
    limit(c, 'bootstrap', 30, 60 * 60 * 1000)
    const now = new Date().toISOString()
    const publicId = await uniquePublicId(deps)
    const password = randomDigits(4)
    const deviceToken = randomToken()
    const screenId = crypto.randomUUID()
    const menuId = crypto.randomUUID()
    await deps.db.run(
      `INSERT INTO menus (
        id, business_id, name, mode, slideshow_interval_sec, title, currency,
        accent_color, background_color, text_color, show_qr, updated_at, created_at
      ) VALUES (?, NULL, ?, 'TEMPLATE', 10, '', 'TRY', '#e07a4c', '#141210', '#f4efe6', 1, ?, ?)`,
      [menuId, 'Menü', now, now],
    )
    await deps.db.run(
      `INSERT INTO screens (
        id, public_id, password_hash, device_token_hash, business_id, name, menu_id,
        orientation, last_seen_at, updated_at, created_at
      ) VALUES (?, ?, ?, ?, NULL, 'TV', ?, 'landscape', NULL, ?, ?)`,
      [screenId, publicId, await hashPassword(password, deps.config.jwtSecret), await sha256Hex(deviceToken), menuId, now, now],
    )
    const origin = originOf(c, deps.config)
    await publishScreenById(deps, screenId, origin)
    const link = editUrl(origin, publicId)
    return c.json({
      publicId,
      password,
      deviceToken,
      editUrl: link,
      manifestUrl: manifestUrl(origin, publicId, deps.config),
      pollIntervalMs: deps.config.pollIntervalMs,
      heartbeatMs: deps.config.heartbeatMs,
      qrSvg: qrSvg(link),
    })
  })

  app.post('/api/player/heartbeat', async (c) => {
    const screen = await screenFromDevice(c, deps)
    const now = Date.now()
    const prev = screen.last_seen_at ? Date.parse(screen.last_seen_at) : 0
    if (!Number.isFinite(prev) || now - prev >= SEEN_WRITE_INTERVAL_MS) {
      await deps.db.run('UPDATE screens SET last_seen_at = ? WHERE id = ?', [new Date(now).toISOString(), screen.id])
    }
    return c.json({ ok: true, publicId: screen.public_id })
  })

  app.post('/api/player/reset', async (c) => {
    const screen = await screenFromDevice(c, deps)
    const origin = originOf(c, deps.config)
    const menuId = screen.menu_id
    await deps.db.run('DELETE FROM screens WHERE id = ?', [screen.id])
    if (menuId) {
      const others = await deps.db.get<{ id: string }>('SELECT id FROM screens WHERE menu_id = ?', [menuId])
      const menu = await deps.db.get<{ business_id: string | null }>('SELECT business_id FROM menus WHERE id = ?', [menuId])
      if (!others && menu && !menu.business_id) {
        const images = await deps.db.all<MenuImageRow>('SELECT * FROM menu_images WHERE menu_id = ?', [menuId])
        for (const image of images) await deps.media.delete(image.storage_key)
        await deps.db.run('DELETE FROM menu_images WHERE menu_id = ?', [menuId])
        await deps.db.run('DELETE FROM menu_items WHERE menu_id = ?', [menuId])
        await deps.db.run('DELETE FROM menus WHERE id = ?', [menuId])
      }
    }
    await publishRemoved(deps, screen.public_id, origin)
    return c.json({ ok: true })
  })

  app.get('/api/player/qr.svg', (c) => {
    const publicId = normalizeCode(c.req.query('publicId') ?? '')
    if (!publicId) throw new HttpError(400, 'publicId is required', 'BAD_FIELD')
    const svg = qrSvg(editUrl(originOf(c, deps.config), publicId))
    return new Response(svg, {
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'public, max-age=86400',
      },
    })
  })
}
