import type { Deps } from './deps.js'
import { publishScreenById } from './publish.js'
import type { MenuImageRow } from './types.js'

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
      await deps.db.run(
        'DELETE FROM screen_images WHERE screen_id = ? AND image_id IN (SELECT id FROM menu_images WHERE menu_id = ?)',
        [screenId, menuId],
      )
      for (let index = 0; index < chosen.length; index += 1) {
        await deps.db.run('INSERT INTO screen_images (screen_id, image_id, sort_order) VALUES (?, ?, ?)', [
          screenId,
          chosen[index],
          index,
        ])
      }
    }
    await publishScreenById(deps, screenId, origin)
    shown.push({
      id: screenId,
      name: screen.name,
      pageCount: menu.mode === 'IMAGES' ? chosen.length : 0,
      slideshowIntervalSec: interval,
      mode: menu.mode,
    })
  }
  return shown
}
