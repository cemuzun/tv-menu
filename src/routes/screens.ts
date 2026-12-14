import type { Context, Hono } from 'hono'
import { assertScreenAccess, loadScreen, requireAuth, requireOwner, requireUser, requireSuper, scopedBusinessId } from '../access.js'
import { hashPassword, normalizeCode } from '../crypto.js'
import { guardScreenPassword } from '../lockout.js'
import { imageUrl, originOf, type AppVars, type Deps } from '../deps.js'
import { replaceScreenPlaylist } from '../show.js'
import { HttpError } from '../http.js'
import { publishRemoved, publishScreenById } from '../publish.js'
import { screenJson } from '../present.js'
import { playlistThumbs } from '../thumbs.js'
import type { AuthToken, MenuImageRow, MenuRow, ScreenRow } from '../types.js'
import { asObject, fitOf, optionalString, orientationOf, requiredString, screenIntervalOf } from '../validate.js'

async function readJson(c: Context): Promise<Record<string, unknown>> {
  try {
    return asObject(await c.req.json())
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'Expected JSON', 'BAD_JSON')
  }
}

async function withMenuName(deps: Deps, screen: ScreenRow) {
  const menuName = screen.menu_id
    ? ((await deps.db.get<{ name: string }>('SELECT name FROM menus WHERE id = ?', [screen.menu_id]))?.name ?? null)
    : null
  return screenJson(screen, menuName)
}

function canList(auth: AuthToken): boolean {
  return auth.typ === 'screen' || auth.typ === 'user'
}

export function registerScreens(app: Hono<{ Variables: AppVars }>, deps: Deps): void {
  app.get('/api/screens', async (c) => {
    const auth = requireAuth(c.get('auth'))
    if (!canList(auth)) throw new HttpError(403, 'Forbidden', 'FORBIDDEN')
    let rows: ScreenRow[] = []
    if (auth.typ === 'screen') {
      const screen = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE id = ?', [auth.sub])
      rows = screen ? [screen] : []
    } else if (auth.role === 'SUPER_ADMIN') {
      const requested = c.req.query('businessId')
      rows = requested
        ? await deps.db.all<ScreenRow>('SELECT * FROM screens WHERE business_id = ? ORDER BY created_at DESC', [requested])
        : await deps.db.all<ScreenRow>('SELECT * FROM screens ORDER BY created_at DESC')
    } else if (auth.role === 'BRANCH_MANAGER' && auth.branchId) {
      rows = await deps.db.all<ScreenRow>('SELECT * FROM screens WHERE business_id = ? AND branch_id = ? ORDER BY created_at DESC', [
        auth.businessId,
        auth.branchId,
      ])
    } else if (auth.businessId) {
      rows = await deps.db.all<ScreenRow>('SELECT * FROM screens WHERE business_id = ? ORDER BY created_at DESC', [
        auth.businessId,
      ])
    }
    const origin = originOf(c, deps.config)
    const thumbs = await playlistThumbs(deps, rows.map((screen) => screen.id), origin)
    const screens = []
    for (const screen of rows) {
      const business = screen.business_id
        ? await deps.db.get<{ name: string }>('SELECT name FROM businesses WHERE id = ?', [screen.business_id])
        : undefined
      const thumb = thumbs.get(screen.id)
      screens.push({
        ...(await withMenuName(deps, screen)),
        businessName: business?.name ?? null,
        thumbnailUrl: thumb?.thumbnailUrl ?? null,
        pageCount: thumb?.pageCount ?? 0,
      })
    }
    return c.json({ screens })
  })

  app.post('/api/screens/claim', async (c) => {
    const body = await readJson(c)
    const staff = requireUser(c.get('auth'))
    const businessId = scopedBusinessId(staff, typeof body.businessId === 'string' ? body.businessId : undefined)
    const publicId = normalizeCode(typeof body.publicId === 'string' ? body.publicId : '')
    const password = typeof body.password === 'string' ? body.password.trim() : ''
    if (!publicId) throw new HttpError(401, 'Screen ID or password is wrong', 'BAD_LOGIN')
    const screen = await guardScreenPassword(c, deps, publicId, password)
    if (screen.business_id && screen.business_id !== businessId) {
      throw new HttpError(409, 'This screen is already registered to another business', 'ALREADY_CLAIMED')
    }
    const name = requiredString(body, 'name', 60)
    const branchId = requiredString(body, 'branchId', 80)
    const branch = await deps.db.get<{ id: string; business_id: string }>('SELECT id, business_id FROM branches WHERE id = ?', [
      branchId,
    ])
    if (!branch || branch.business_id !== businessId) throw new HttpError(404, 'Branch not found', 'NOT_FOUND')
    if (staff.role === 'BRANCH_MANAGER' && staff.branchId !== branch.id) {
      throw new HttpError(403, 'You can add screens only to your branch', 'FORBIDDEN')
    }
    const now = new Date().toISOString()
    await deps.db.run('UPDATE screens SET business_id = ?, branch_id = ?, name = ?, updated_at = ? WHERE id = ?', [
      businessId,
      branch.id,
      name,
      now,
      screen.id,
    ])
    if (screen.menu_id) {
      await deps.db.run('UPDATE menus SET business_id = ? WHERE id = ? AND business_id IS NULL', [
        businessId,
        screen.menu_id,
      ])
    }
    await publishScreenById(deps, screen.id, originOf(c, deps.config))
    const updated = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE id = ?', [screen.id])
    if (!updated) throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
    return c.json({ screen: await withMenuName(deps, updated) })
  })

  app.get('/api/screens/:id/pages', async (c) => {
    const screen = await assertScreenAccess(deps.db, c.get('auth'), c.req.param('id'))
    const origin = originOf(c, deps.config)
    const named = await deps.db.all<MenuImageRow & { place_order: number; menu_name: string }>(
      `SELECT i.*, p.sort_order AS place_order, m.name AS menu_name
       FROM screen_images p
       JOIN menu_images i ON i.id = p.image_id
       JOIN menus m ON m.id = i.menu_id
       WHERE p.screen_id = ?
       ORDER BY p.sort_order ASC, i.created_at ASC`,
      [screen.id],
    )
    return c.json({
      pages: named.map((image) => ({
        id: image.id,
        url: imageUrl(origin, image.storage_key, deps.config),
        sortOrder: image.place_order,
        menuName: image.menu_name,
      })),
    })
  })

  app.put('/api/screens/:id/pages/order', async (c) => {
    const screen = await assertScreenAccess(deps.db, c.get('auth'), c.req.param('id'))
    const body = await readJson(c)
    const ids = body.ids
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
      throw new HttpError(400, 'ids must be a list of strings', 'BAD_FIELD')
    }
    const existing = await deps.db.all<{ image_id: string }>('SELECT image_id FROM screen_images WHERE screen_id = ?', [screen.id])
    const current = new Set(existing.map((row) => row.image_id))
    if (ids.length !== current.size || new Set(ids).size !== ids.length || ids.some((id) => !current.has(id as string))) {
      throw new HttpError(400, 'ids must list every page once', 'BAD_ORDER')
    }
    for (let index = 0; index < ids.length; index += 1) {
      await deps.db.run('UPDATE screen_images SET sort_order = ? WHERE screen_id = ? AND image_id = ?', [
        index,
        screen.id,
        ids[index],
      ])
    }
    const now = new Date().toISOString()
    await deps.db.run('UPDATE screens SET updated_at = ? WHERE id = ?', [now, screen.id])
    await publishScreenById(deps, screen.id, originOf(c, deps.config))
    return c.json({ ok: true })
  })

  app.put('/api/screens/:id/show', async (c) => {
    const auth = c.get('auth')
    const screen = await assertScreenAccess(deps.db, c.get('auth'), c.req.param('id'))
    if (!auth || auth.typ !== 'user') throw new HttpError(403, 'The business account chooses what a screen shows', 'FORBIDDEN')
    if (auth.role === 'BRANCH_MANAGER' && auth.branchId !== screen.branch_id) {
      throw new HttpError(403, 'You can update screens only in your branch', 'FORBIDDEN')
    }
    const body = await readJson(c)
    if (!Array.isArray(body.imageIds) || body.imageIds.some((id) => typeof id !== 'string')) {
      throw new HttpError(400, 'imageIds is required', 'BAD_FIELD')
    }
    const imageIds = body.imageIds.filter((id): id is string => typeof id === 'string')
    const interval = imageIds.length > 1 && body.slideshowIntervalSec !== undefined ? screenIntervalOf(body.slideshowIntervalSec) : null
    const shown = await replaceScreenPlaylist(deps, screen, imageIds, interval, originOf(c, deps.config))
    return c.json({ screen: shown })
  })

  app.post('/api/screens/:id/password', async (c) => {
    const auth = c.get('auth')
    const screen = await assertScreenAccess(deps.db, c.get('auth'), c.req.param('id'))
    if (!auth || auth.typ !== 'user') throw new HttpError(403, 'The business account sets the screen password', 'FORBIDDEN')
    if (auth.role === 'BRANCH_MANAGER' && auth.branchId !== screen.branch_id) {
      throw new HttpError(403, 'You can update screens only in your branch', 'FORBIDDEN')
    }
    const body = await readJson(c)
    const password = typeof body.password === 'string' ? body.password.trim() : ''
    if (!/^\d{4}$/.test(password)) throw new HttpError(400, 'Screen password must be 4 digits', 'BAD_SCREEN_PASSWORD')
    const now = new Date().toISOString()
    await deps.db.run('UPDATE screens SET password_hash = ?, updated_at = ? WHERE id = ?', [
      await hashPassword(password, deps.config.jwtSecret),
      now,
      screen.id,
    ])
    if (deps.notify) await deps.notify(screen.public_id, { type: 'credentials', password })
    return c.json({ ok: true })
  })

  app.post('/api/screens/:id/show-code', async (c) => {
    const auth = c.get('auth')
    const screen = await assertScreenAccess(deps.db, c.get('auth'), c.req.param('id'))
    if (!auth || auth.typ !== 'user') throw new HttpError(403, 'The business account shows the screen code', 'FORBIDDEN')
    if (auth.role === 'BRANCH_MANAGER' && auth.branchId !== screen.branch_id) {
      throw new HttpError(403, 'You can update screens only in your branch', 'FORBIDDEN')
    }
    const seconds = 150
    if (deps.notify) await deps.notify(screen.public_id, { type: 'showCode', seconds })
    return c.json({ ok: true, seconds })
  })

  app.patch('/api/screens/:id', async (c) => {
    const screen = await assertScreenAccess(deps.db, c.get('auth'), c.req.param('id'))
    const body = await readJson(c)
    const auth = c.get('auth')
    const name = optionalString(body, 'name', 60)
    const orientation = body.orientation === undefined ? undefined : orientationOf(body.orientation)
    const fit = body.fit === undefined ? undefined : fitOf(body.fit)
    const interval = body.slideshowIntervalSec === undefined ? screen.slideshow_interval_sec || 10 : screenIntervalOf(body.slideshowIntervalSec)
    let branchId = screen.branch_id
    if (typeof body.branchId === 'string') {
      if (!auth || auth.typ !== 'user' || (auth.role !== 'OWNER' && auth.role !== 'SUPER_ADMIN')) {
        throw new HttpError(403, 'Only the business owner can move screens', 'FORBIDDEN')
      }
      const branch = await deps.db.get<{ id: string; business_id: string }>('SELECT id, business_id FROM branches WHERE id = ?', [
        body.branchId,
      ])
      if (!branch || branch.business_id !== screen.business_id) throw new HttpError(404, 'Branch not found', 'NOT_FOUND')
      branchId = branch.id
    }
    let menuId = screen.menu_id
    if (body.menuId === null) menuId = null
    if (typeof body.menuId === 'string') {
      if (!auth || auth.typ !== 'user') throw new HttpError(403, 'Only the business account can assign menus', 'FORBIDDEN')
      const menu = await deps.db.get<MenuRow>('SELECT * FROM menus WHERE id = ?', [body.menuId])
      if (!menu || menu.business_id !== screen.business_id) throw new HttpError(404, 'Menu not found', 'NOT_FOUND')
      menuId = menu.id
    }
    const now = new Date().toISOString()
    await deps.db.run(
      'UPDATE screens SET name = ?, orientation = ?, fit = ?, menu_id = ?, branch_id = ?, slideshow_interval_sec = ?, updated_at = ? WHERE id = ?',
      [
        name && name.length > 0 ? name : screen.name,
        orientation ?? screen.orientation,
        fit ?? (screen.fit === 'cover' ? 'cover' : 'contain'),
        menuId,
        branchId,
        interval,
        now,
        screen.id,
      ],
    )
    await publishScreenById(deps, screen.id, originOf(c, deps.config))
    const updated = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE id = ?', [screen.id])
    if (!updated) throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
    return c.json({ screen: await withMenuName(deps, updated) })
  })

  app.delete('/api/screens/:id', async (c) => {
    const auth = c.get('auth')
    const screen = await assertScreenAccess(deps.db, auth, c.req.param('id'))
    if (!auth || auth.typ === 'screen') throw new HttpError(403, 'The business account removes screens', 'FORBIDDEN')
    if (auth.role === 'BRANCH_MANAGER' && auth.branchId !== screen.branch_id) {
      throw new HttpError(403, 'You can remove screens only from your branch', 'FORBIDDEN')
    }
    if (auth.role !== 'SUPER_ADMIN' && auth.role !== 'OWNER' && auth.role !== 'BRANCH_MANAGER') requireOwner(auth)
    await retireScreen(deps, screen, originOf(c, deps.config))
    return c.json({ ok: true })
  })

  app.post('/api/admin/screens/:id/assign', async (c) => {
    requireSuper(c.get('auth'))
    const body = await readJson(c)
    const screen = await loadScreen(deps.db, c.req.param('id'))
    if (screen.business_id) throw new HttpError(409, 'This screen is already registered to another business', 'ALREADY_CLAIMED')
    const businessId = requiredString(body, 'businessId', 80)
    const branchId = requiredString(body, 'branchId', 80)
    const business = await deps.db.get<{ id: string }>('SELECT id FROM businesses WHERE id = ?', [businessId])
    if (!business) throw new HttpError(404, 'Business not found', 'NOT_FOUND')
    const branch = await deps.db.get<{ id: string; business_id: string }>('SELECT id, business_id FROM branches WHERE id = ?', [
      branchId,
    ])
    if (!branch || branch.business_id !== businessId) throw new HttpError(404, 'Branch not found', 'NOT_FOUND')
    const now = new Date().toISOString()
    await deps.db.run('UPDATE screens SET business_id = ?, branch_id = ?, updated_at = ? WHERE id = ?', [
      businessId,
      branch.id,
      now,
      screen.id,
    ])
    if (screen.menu_id) {
      await deps.db.run('UPDATE menus SET business_id = ? WHERE id = ? AND business_id IS NULL', [businessId, screen.menu_id])
    }
    await publishScreenById(deps, screen.id, originOf(c, deps.config))
    const updated = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE id = ?', [screen.id])
    if (!updated) throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
    return c.json({ screen: await withMenuName(deps, updated) })
  })

  app.get('/api/admin/screens', async (c) => {
    requireSuper(c.get('auth'))
    const rows = await deps.db.all<ScreenRow>('SELECT * FROM screens ORDER BY created_at DESC')
    const screens = []
    for (const screen of rows) {
      const business = screen.business_id
        ? await deps.db.get<{ name: string; active: number }>('SELECT name, active FROM businesses WHERE id = ?', [
            screen.business_id,
          ])
        : undefined
      screens.push({
        ...(await withMenuName(deps, screen)),
        businessName: business?.name ?? null,
        businessActive: business ? business.active === 1 : null,
      })
    }
    return c.json({ screens })
  })
}

async function retireScreen(deps: Deps, screen: ScreenRow, origin: string): Promise<void> {
  await deps.db.run('DELETE FROM screen_images WHERE screen_id = ?', [screen.id])
  const menuId = screen.menu_id
  await deps.db.run('DELETE FROM screens WHERE id = ?', [screen.id])
  if (menuId) {
    const others = await deps.db.get<{ id: string }>('SELECT id FROM screens WHERE menu_id = ?', [menuId])
    const menu = await deps.db.get<{ business_id: string | null }>('SELECT business_id FROM menus WHERE id = ?', [menuId])
    if (!others && menu && !menu.business_id) {
      const images = await deps.db.all<MenuImageRow>('SELECT * FROM menu_images WHERE menu_id = ?', [menuId])
      for (const image of images) {
        await deps.db.run('DELETE FROM screen_images WHERE image_id = ?', [image.id])
        await deps.media.delete(image.storage_key)
      }
      await deps.db.run('DELETE FROM menu_images WHERE menu_id = ?', [menuId])
      await deps.db.run('DELETE FROM menu_items WHERE menu_id = ?', [menuId])
      await deps.db.run('DELETE FROM menus WHERE id = ?', [menuId])
    }
  }
  await publishRemoved(deps, screen.public_id, origin)
}
