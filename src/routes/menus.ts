import type { Context, Hono } from 'hono'
import { assertMenuAccess, requireAuth, requireUser, scopedBusinessId } from '../access.js'
import { imageUrl, originOf, type AppVars, type Deps } from '../deps.js'
import { HttpError } from '../http.js'
import { publishMenuScreens, publishScreenById } from '../publish.js'
import { imageJson, itemJson, menuJson } from '../present.js'
import { menuPreviews } from '../thumbs.js'
import { MAX_UPLOAD_BYTES, type MenuImageRow, type MenuItemRow, type MenuRow } from '../types.js'
import { asObject, boolOf, colorOf, intervalOf, modeOf, optionalString, priceToCents, requiredString, sniffImage } from '../validate.js'

async function readJson(c: Context): Promise<Record<string, unknown>> {
  const len = Number(c.req.header('content-length') ?? '0')
  if (len > 200_000) throw new HttpError(413, 'Body too large', 'TOO_LARGE')
  try {
    return asObject(await c.req.json())
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'Expected JSON', 'BAD_JSON')
  }
}

async function readImage(c: Context): Promise<Uint8Array> {
  const len = Number(c.req.header('content-length') ?? '0')
  if (len > MAX_UPLOAD_BYTES + 50_000) throw new HttpError(413, 'File too large', 'TOO_LARGE')
  const body = await c.req.parseBody()
  const file = body.file
  if (!(file instanceof File)) throw new HttpError(400, 'Choose an image file', 'BAD_FILE')
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'File too large', 'TOO_LARGE')
  return new Uint8Array(await file.arrayBuffer())
}

async function touchMenu(deps: Deps, menuId: string): Promise<void> {
  await deps.db.run('UPDATE menus SET updated_at = ? WHERE id = ?', [new Date().toISOString(), menuId])
}

export function registerMenus(app: Hono<{ Variables: AppVars }>, deps: Deps): void {
  app.get('/api/menus', async (c) => {
    const auth = requireAuth(c.get('auth'))
    let rows: MenuRow[] = []
    if (auth.typ === 'user' && auth.role === 'SUPER_ADMIN') {
      const requested = c.req.query('businessId')
      rows = requested
        ? await deps.db.all<MenuRow>('SELECT * FROM menus WHERE business_id = ? ORDER BY updated_at DESC', [requested])
        : await deps.db.all<MenuRow>('SELECT * FROM menus ORDER BY updated_at DESC')
    } else if (auth.typ === 'user' && (auth.role === 'OWNER' || auth.role === 'BRANCH_MANAGER') && auth.businessId) {
      rows = await deps.db.all<MenuRow>('SELECT * FROM menus WHERE business_id = ? ORDER BY updated_at DESC', [
        auth.businessId,
      ])
    } else if (auth.typ === 'screen') {
      const screen = await deps.db.get<{ menu_id: string | null }>('SELECT menu_id FROM screens WHERE id = ?', [auth.sub])
      if (screen?.menu_id) {
        const menu = await deps.db.get<MenuRow>('SELECT * FROM menus WHERE id = ?', [screen.menu_id])
        rows = menu ? [menu] : []
      }
    }
    const origin = originOf(c, deps.config)
    const previews = await menuPreviews(deps, rows.map((menu) => menu.id), origin)
    const withImages = c.req.query('images') === '1'
    return c.json({
      menus: rows.map((menu) => {
        const preview = previews.get(menu.id)
        return {
          ...menuJson(menu),
          thumbnailUrl: preview?.thumbnailUrl ?? null,
          imageCount: preview?.imageCount ?? 0,
          previewUrls: preview?.previewUrls ?? [],
          ...(withImages ? { images: preview?.images ?? [] } : {}),
        }
      }),
    })
  })

  app.post('/api/menus', async (c) => {
    const body = await readJson(c)
    const user = requireUser(c.get('auth'))
    const businessId = scopedBusinessId(user, typeof body.businessId === 'string' ? body.businessId : undefined)
    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    const mode = body.mode === undefined ? 'TEMPLATE' : modeOf(body.mode)
    await deps.db.run(
      `INSERT INTO menus (
        id, business_id, name, mode, slideshow_interval_sec, title, currency,
        accent_color, background_color, text_color, show_qr, updated_at, created_at
      ) VALUES (?, ?, ?, ?, 10, ?, 'TRY', '#e07a4c', '#141210', '#f4efe6', ?, ?, ?)`,
      [id, businessId, requiredString(body, 'name', 80), mode, requiredString(body, 'name', 80), mode === 'IMAGES' ? 0 : 1, now, now],
    )
    const menu = await deps.db.get<MenuRow>('SELECT * FROM menus WHERE id = ?', [id])
    if (!menu) throw new HttpError(500, 'Menu was not created', 'INTERNAL')
    return c.json({ menu: menuJson(menu) }, 201)
  })

  app.get('/api/menus/:id', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const origin = originOf(c, deps.config)
    const images = await deps.db.all<MenuImageRow>(
      'SELECT * FROM menu_images WHERE menu_id = ? ORDER BY sort_order ASC, created_at ASC',
      [menu.id],
    )
    const items = await deps.db.all<MenuItemRow>(
      'SELECT * FROM menu_items WHERE menu_id = ? ORDER BY sort_order ASC, name ASC',
      [menu.id],
    )
    const usedBy = await deps.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM screens WHERE menu_id = ?', [
      menu.id,
    ])
    const links = await deps.db.all<{ image_id: string; screen_id: string }>(
      `SELECT p.image_id, p.screen_id
       FROM screen_images p
       JOIN menu_images i ON i.id = p.image_id
       WHERE i.menu_id = ?`,
      [menu.id],
    )
    const byImage = new Map<string, string[]>()
    for (const link of links) {
      const list = byImage.get(link.image_id) ?? []
      list.push(link.screen_id)
      byImage.set(link.image_id, list)
    }
    const auth = c.get('auth')
    let screens = menu.business_id
      ? await deps.db.all<{ id: string; name: string; public_id: string; branch_id: string | null; branch_name: string | null }>(
          `SELECT s.id, s.name, s.public_id, s.branch_id, b.name AS branch_name
           FROM screens s
           LEFT JOIN branches b ON b.id = s.branch_id
           WHERE s.business_id = ?
           ORDER BY b.name ASC, s.name ASC`,
          [menu.business_id],
        )
      : []
    if (auth?.typ === 'user' && auth.role === 'BRANCH_MANAGER' && auth.branchId) {
      screens = screens.filter((screen) => screen.branch_id === auth.branchId)
    }
    if (auth?.typ === 'screen') screens = screens.filter((screen) => screen.id === auth.sub)
    return c.json({
      menu: menuJson(menu),
      images: images.map((image) => imageJson(image, imageUrl(origin, image.storage_key, deps.config), byImage.get(image.id) ?? [])),
      items: items.map(itemJson),
      screenCount: usedBy?.count ?? 0,
      screens: screens.map((screen) => ({
        id: screen.id,
        name: screen.name,
        publicId: screen.public_id,
        branchId: screen.branch_id,
        branchName: screen.branch_name,
      })),
    })
  })

  app.patch('/api/menus/:id', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const body = await readJson(c)
    const name = optionalString(body, 'name', 80)
    const title = optionalString(body, 'title', 80)
    const currency = optionalString(body, 'currency', 8)
    const mode = body.mode === undefined ? menu.mode : modeOf(body.mode)
    const interval = body.slideshowIntervalSec === undefined ? menu.slideshow_interval_sec : intervalOf(body.slideshowIntervalSec)
    const accent = colorOf(body, 'accentColor') ?? menu.accent_color
    const background = colorOf(body, 'backgroundColor') ?? menu.background_color
    const text = colorOf(body, 'textColor') ?? menu.text_color
    const showQr = body.showQr === undefined ? menu.show_qr === 1 : boolOf(body.showQr)
    const now = new Date().toISOString()
    await deps.db.run(
      `UPDATE menus SET name = ?, mode = ?, slideshow_interval_sec = ?, title = ?, currency = ?,
        accent_color = ?, background_color = ?, text_color = ?, show_qr = ?, updated_at = ? WHERE id = ?`,
      [
        name && name.length > 0 ? name : menu.name,
        mode,
        interval,
        title === undefined ? menu.title : title,
        (currency && currency.length > 0 ? currency : menu.currency).toUpperCase(),
        accent,
        background,
        text,
        showQr ? 1 : 0,
        now,
        menu.id,
      ],
    )
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    const updated = await deps.db.get<MenuRow>('SELECT * FROM menus WHERE id = ?', [menu.id])
    if (!updated) throw new HttpError(404, 'Menu not found', 'NOT_FOUND')
    return c.json({ menu: menuJson(updated) })
  })

  app.delete('/api/menus/:id', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const origin = originOf(c, deps.config)
    const screens = await deps.db.all<{ id: string }>('SELECT id FROM screens WHERE menu_id = ?', [menu.id])
    const images = await deps.db.all<MenuImageRow>('SELECT * FROM menu_images WHERE menu_id = ?', [menu.id])
    for (const image of images) {
      await deps.db.run('DELETE FROM screen_images WHERE image_id = ?', [image.id])
      await deps.media.delete(image.storage_key)
    }
    await deps.db.run('DELETE FROM menu_images WHERE menu_id = ?', [menu.id])
    await deps.db.run('DELETE FROM menu_items WHERE menu_id = ?', [menu.id])
    const now = new Date().toISOString()
    await deps.db.run('UPDATE screens SET menu_id = NULL, updated_at = ? WHERE menu_id = ?', [now, menu.id])
    await deps.db.run('DELETE FROM menus WHERE id = ?', [menu.id])
    for (const screen of screens) await publishScreenById(deps, screen.id, origin)
    return c.json({ ok: true })
  })

  app.post('/api/menus/:id/items', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const body = await readJson(c)
    const max = await deps.db.get<{ sort_order: number | null }>(
      'SELECT MAX(sort_order) AS sort_order FROM menu_items WHERE menu_id = ?',
      [menu.id],
    )
    const id = crypto.randomUUID()
    await deps.db.run(
      `INSERT INTO menu_items (id, menu_id, category, name, description, price_cents, sort_order, available)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        menu.id,
        optionalString(body, 'category', 40) ?? '',
        requiredString(body, 'name', 80),
        optionalString(body, 'description', 200) ?? '',
        priceToCents(body.price),
        (max?.sort_order ?? -1) + 1,
        boolOf(body.available, true) ? 1 : 0,
      ],
    )
    await touchMenu(deps, menu.id)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    const item = await deps.db.get<MenuItemRow>('SELECT * FROM menu_items WHERE id = ?', [id])
    if (!item) throw new HttpError(500, 'Item was not created', 'INTERNAL')
    return c.json({ item: itemJson(item) }, 201)
  })

  app.patch('/api/menus/:id/items/:itemId', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const item = await deps.db.get<MenuItemRow>('SELECT * FROM menu_items WHERE id = ? AND menu_id = ?', [
      c.req.param('itemId'),
      menu.id,
    ])
    if (!item) throw new HttpError(404, 'Item not found', 'NOT_FOUND')
    const body = await readJson(c)
    await deps.db.run(
      `UPDATE menu_items SET category = ?, name = ?, description = ?, price_cents = ?, available = ? WHERE id = ?`,
      [
        body.category === undefined ? item.category : (optionalString(body, 'category', 40) ?? ''),
        body.name === undefined ? item.name : requiredString(body, 'name', 80),
        body.description === undefined ? item.description : (optionalString(body, 'description', 200) ?? ''),
        body.price === undefined ? item.price_cents : priceToCents(body.price),
        body.available === undefined ? item.available : boolOf(body.available) ? 1 : 0,
        item.id,
      ],
    )
    await touchMenu(deps, menu.id)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    const updated = await deps.db.get<MenuItemRow>('SELECT * FROM menu_items WHERE id = ?', [item.id])
    if (!updated) throw new HttpError(404, 'Item not found', 'NOT_FOUND')
    return c.json({ item: itemJson(updated) })
  })

  app.delete('/api/menus/:id/items/:itemId', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const item = await deps.db.get<{ id: string }>('SELECT id FROM menu_items WHERE id = ? AND menu_id = ?', [
      c.req.param('itemId'),
      menu.id,
    ])
    if (!item) throw new HttpError(404, 'Item not found', 'NOT_FOUND')
    await deps.db.run('DELETE FROM menu_items WHERE id = ?', [item.id])
    await touchMenu(deps, menu.id)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    return c.json({ ok: true })
  })

  app.post('/api/menus/:id/items/order', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const body = await readJson(c)
    await reorder(deps, menu.id, 'menu_items', body.ids)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    return c.json({ ok: true })
  })

  app.post('/api/menus/:id/images', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const count = await deps.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM menu_images WHERE menu_id = ?', [
      menu.id,
    ])
    if ((count?.count ?? 0) >= 30) throw new HttpError(400, 'A menu can hold 30 images', 'TOO_MANY')
    const bytes = await readImage(c)
    const sniffed = sniffImage(bytes)
    const key = `media/${crypto.randomUUID()}.${sniffed.ext}`
    await deps.media.put(key, bytes, sniffed.mime, 'public, max-age=31536000, immutable')
    const max = await deps.db.get<{ sort_order: number | null }>(
      'SELECT MAX(sort_order) AS sort_order FROM menu_images WHERE menu_id = ?',
      [menu.id],
    )
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await deps.db.run(
      'INSERT INTO menu_images (id, menu_id, storage_key, mime_type, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, menu.id, key, sniffed.mime, (max?.sort_order ?? -1) + 1, now],
    )
    await touchMenu(deps, menu.id)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    const image = await deps.db.get<MenuImageRow>('SELECT * FROM menu_images WHERE id = ?', [id])
    if (!image) throw new HttpError(500, 'Image was not saved', 'INTERNAL')
    return c.json({ image: imageJson(image, imageUrl(originOf(c, deps.config), key, deps.config)) }, 201)
  })

  app.post('/api/menus/:id/images/:imageId/replace', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const image = await deps.db.get<MenuImageRow>('SELECT * FROM menu_images WHERE id = ? AND menu_id = ?', [
      c.req.param('imageId'),
      menu.id,
    ])
    if (!image) throw new HttpError(404, 'Image not found', 'NOT_FOUND')
    const bytes = await readImage(c)
    const sniffed = sniffImage(bytes)
    const key = `media/${crypto.randomUUID()}.${sniffed.ext}`
    await deps.media.put(key, bytes, sniffed.mime, 'public, max-age=31536000, immutable')
    await deps.db.run('UPDATE menu_images SET storage_key = ?, mime_type = ? WHERE id = ?', [key, sniffed.mime, image.id])
    await deps.media.delete(image.storage_key)
    await touchMenu(deps, menu.id)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    const updated = await deps.db.get<MenuImageRow>('SELECT * FROM menu_images WHERE id = ?', [image.id])
    if (!updated) throw new HttpError(404, 'Image not found', 'NOT_FOUND')
    return c.json({ image: imageJson(updated, imageUrl(originOf(c, deps.config), key, deps.config)) })
  })

  app.delete('/api/menus/:id/images/:imageId', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const image = await deps.db.get<MenuImageRow>('SELECT * FROM menu_images WHERE id = ? AND menu_id = ?', [
      c.req.param('imageId'),
      menu.id,
    ])
    if (!image) throw new HttpError(404, 'Image not found', 'NOT_FOUND')
    await deps.db.run('DELETE FROM screen_images WHERE image_id = ?', [image.id])
    await deps.db.run('DELETE FROM menu_images WHERE id = ?', [image.id])
    await deps.media.delete(image.storage_key)
    await touchMenu(deps, menu.id)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    return c.json({ ok: true })
  })

  app.put('/api/menus/:id/placements', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const body = await readJson(c)
    const pages = body.pages
    if (!Array.isArray(pages)) throw new HttpError(400, 'pages is required', 'BAD_FIELD')
    const images = await deps.db.all<{ id: string }>('SELECT id FROM menu_images WHERE menu_id = ?', [menu.id])
    const imageIds = new Set(images.map((image) => image.id))
    const auth = c.get('auth')
    const branchFilter = typeof body.branchId === 'string' ? body.branchId : undefined
    let allowed = menu.business_id
      ? await deps.db.all<{ id: string; branch_id: string | null }>('SELECT id, branch_id FROM screens WHERE business_id = ?', [
          menu.business_id,
        ])
      : await deps.db.all<{ id: string; branch_id: string | null }>('SELECT id, branch_id FROM screens WHERE menu_id = ?', [
          menu.id,
        ])
    if (auth?.typ === 'user' && auth.role === 'BRANCH_MANAGER' && auth.branchId) {
      allowed = allowed.filter((screen) => screen.branch_id === auth.branchId)
    }
    if (auth?.typ === 'screen') allowed = allowed.filter((screen) => screen.id === auth.sub)
    if (branchFilter) allowed = allowed.filter((screen) => screen.branch_id === branchFilter)
    const allowedIds = new Set(allowed.map((screen) => screen.id))
    for (const screenId of allowedIds) {
      await deps.db.run('DELETE FROM screen_images WHERE screen_id = ? AND image_id IN (SELECT id FROM menu_images WHERE menu_id = ?)', [
        screenId,
        menu.id,
      ])
    }
    const nextOrder = new Map<string, number>()
    for (const page of pages) {
      if (!page || typeof page !== 'object') throw new HttpError(400, 'pages is required', 'BAD_FIELD')
      const record = page as { imageId?: unknown; screenIds?: unknown }
      if (typeof record.imageId !== 'string' || !imageIds.has(record.imageId)) {
        throw new HttpError(400, 'Unknown page', 'BAD_FIELD')
      }
      if (!Array.isArray(record.screenIds)) throw new HttpError(400, 'screenIds is required', 'BAD_FIELD')
      for (const screenId of record.screenIds) {
        if (typeof screenId !== 'string' || !allowedIds.has(screenId)) {
          throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
        }
        const sort = nextOrder.get(screenId) ?? 0
        nextOrder.set(screenId, sort + 1)
        await deps.db.run('INSERT INTO screen_images (screen_id, image_id, sort_order) VALUES (?, ?, ?)', [
          screenId,
          record.imageId,
          sort,
        ])
      }
    }
    const now = new Date().toISOString()
    for (const screenId of nextOrder.keys()) {
      await deps.db.run('UPDATE screens SET menu_id = ?, updated_at = ? WHERE id = ?', [menu.id, now, screenId])
    }
    await touchMenu(deps, menu.id)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    return c.json({ ok: true })
  })

  app.post('/api/menus/:id/images/order', async (c) => {
    const menu = await assertMenuAccess(deps.db, c.get('auth'), c.req.param('id'))
    const body = await readJson(c)
    await reorder(deps, menu.id, 'menu_images', body.ids)
    await publishMenuScreens(deps, menu.id, originOf(c, deps.config))
    return c.json({ ok: true })
  })
}

async function reorder(deps: Deps, menuId: string, table: 'menu_items' | 'menu_images', ids: unknown): Promise<void> {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    throw new HttpError(400, 'ids must be a list of strings', 'BAD_FIELD')
  }
  const column = table === 'menu_items' ? 'menu_items' : 'menu_images'
  const existing = await deps.db.all<{ id: string }>(`SELECT id FROM ${column} WHERE menu_id = ?`, [menuId])
  const current = new Set(existing.map((row) => row.id))
  if (ids.length !== current.size || new Set(ids).size !== ids.length || ids.some((id) => !current.has(id))) {
    throw new HttpError(400, 'ids must list every row once', 'BAD_ORDER')
  }
  for (let index = 0; index < ids.length; index += 1) {
    await deps.db.run(`UPDATE ${column} SET sort_order = ? WHERE id = ? AND menu_id = ?`, [index, ids[index] ?? '', menuId])
  }
  await touchMenu(deps, menuId)
}
