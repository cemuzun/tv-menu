import type { Deps } from './deps.js'
import { HttpError } from './http.js'
import { publishScreenById } from './publish.js'
import type { MenuImageRow, ScreenRow } from './types.js'

export type ShownScreen = {
  id: string
  name: string
  pageCount: number
  slideshowIntervalSec: number
  mode: string
}

export async function showMenuOnScreens(
  deps: Deps,
  screenIds: string[],
  menuId: string,
  origin: string,
  options?: { imageIds?: string[] | null; interval?: number | null },
): Promise<ShownScreen[]> {
  const menu = await deps.db.get<{ id: string; mode: string }>('SELECT id, mode FROM menus WHERE id = ?', [menuId])
  if (!menu) return []
  const images =
    menu.mode === 'IMAGES'
      ? await deps.db.all<MenuImageRow>(
          'SELECT * FROM menu_images WHERE menu_id = ? ORDER BY sort_order ASC, created_at ASC',
          [menuId],
        )
      : []
  const allowed = new Set(images.map((image) => image.id))
  const chosen = options?.imageIds ? options.imageIds.filter((id) => allowed.has(id)) : images.map((image) => image.id)
  const now = new Date().toISOString()
  const shown: ShownScreen[] = []
  for (const screenId of screenIds) {
    const screen = await deps.db.get<{ id: string; name: string; slideshow_interval_sec: number }>(
      'SELECT id, name, slideshow_interval_sec FROM screens WHERE id = ?',
      [screenId],
    )
    if (!screen) continue
    const interval = options?.interval ?? (screen.slideshow_interval_sec || 10)
    await deps.db.run('UPDATE screens SET menu_id = ?, slideshow_interval_sec = ?, updated_at = ? WHERE id = ?', [
      menuId,
      interval,
      now,
      screenId,
    ])
    if (menu.mode === 'IMAGES') {
      const existing = await deps.db.all<{ image_id: string; sort_order: number }>(
        'SELECT image_id, sort_order FROM screen_images WHERE screen_id = ?',
        [screenId],
      )
      const have = new Set(existing.map((row) => row.image_id))
      let next = existing.reduce((max, row) => Math.max(max, row.sort_order), -1) + 1
      for (const imageId of chosen) {
        if (!imageId || have.has(imageId)) continue
        await deps.db.run('INSERT INTO screen_images (screen_id, image_id, sort_order) VALUES (?, ?, ?)', [
          screenId,
          imageId,
          next,
        ])
        next += 1
      }
    }
    await publishScreenById(deps, screenId, origin)
    const counted = await deps.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM screen_images WHERE screen_id = ?', [
      screenId,
    ])
    shown.push({
      id: screenId,
      name: screen.name,
      pageCount: menu.mode === 'IMAGES' ? (counted?.count ?? 0) : 0,
      slideshowIntervalSec: interval,
      mode: menu.mode,
    })
  }
  return shown
}

export async function replaceScreenPlaylist(
  deps: Deps,
  screen: ScreenRow,
  imageIds: string[],
  interval: number | null,
  origin: string,
): Promise<ShownScreen> {
  const unique = [...new Set(imageIds)]
  const rows = unique.length
    ? await deps.db.all<{ id: string; menu_id: string; business_id: string | null }>(
        `SELECT i.id, i.menu_id, m.business_id
         FROM menu_images i
         JOIN menus m ON m.id = i.menu_id
         WHERE i.id IN (${unique.map(() => '?').join(', ')})`,
        unique,
      )
    : []
  if (rows.length !== unique.length) throw new HttpError(404, 'Page not found', 'NOT_FOUND')
  if (screen.business_id && rows.some((row) => row.business_id !== screen.business_id)) {
    throw new HttpError(404, 'Page not found', 'NOT_FOUND')
  }
  const byId = new Map(rows.map((row) => [row.id, row]))
  await deps.db.run('DELETE FROM screen_images WHERE screen_id = ?', [screen.id])
  for (let index = 0; index < unique.length; index += 1) {
    await deps.db.run('INSERT INTO screen_images (screen_id, image_id, sort_order) VALUES (?, ?, ?)', [
      screen.id,
      unique[index],
      index,
    ])
  }
  const menuId = unique.length ? (byId.get(unique[0] ?? '')?.menu_id ?? screen.menu_id) : screen.menu_id
  const nextInterval = interval ?? (screen.slideshow_interval_sec || 10)
  const now = new Date().toISOString()
  await deps.db.run('UPDATE screens SET menu_id = ?, slideshow_interval_sec = ?, updated_at = ? WHERE id = ?', [
    menuId,
    nextInterval,
    now,
    screen.id,
  ])
  await publishScreenById(deps, screen.id, origin)
  return {
    id: screen.id,
    name: screen.name,
    pageCount: unique.length,
    slideshowIntervalSec: nextInterval,
    mode: unique.length > 0 ? 'IMAGES' : 'IMAGES',
  }
}
