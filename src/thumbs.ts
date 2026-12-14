import { imageUrl, type Deps } from './deps.js'

export type ScreenThumb = { thumbnailUrl: string; pageCount: number }

export type MenuPreview = {
  thumbnailUrl: string
  imageCount: number
  previewUrls: string[]
  images: Array<{ id: string; url: string }>
}

function marks(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ')
}

export async function playlistThumbs(deps: Deps, screenIds: string[], origin: string): Promise<Map<string, ScreenThumb>> {
  const result = new Map<string, ScreenThumb>()
  if (screenIds.length === 0) return result
  const rows = await deps.db.all<{ screen_id: string; storage_key: string }>(
    `SELECT p.screen_id, i.storage_key
     FROM screen_images p
     JOIN menu_images i ON i.id = p.image_id
     WHERE p.screen_id IN (${marks(screenIds.length)})
     ORDER BY p.sort_order ASC, i.created_at ASC`,
    screenIds,
  )
  for (const row of rows) {
    const current = result.get(row.screen_id)
    if (!current) {
      result.set(row.screen_id, {
        thumbnailUrl: imageUrl(origin, row.storage_key, deps.config),
        pageCount: 1,
      })
    } else {
      current.pageCount += 1
    }
  }
  return result
}

export async function branchThumbnailUrls(deps: Deps, branchIds: string[], origin: string): Promise<Map<string, string>> {
  const result = new Map<string, string>()
  if (branchIds.length === 0) return result
  const rows = await deps.db.all<{ branch_id: string; storage_key: string }>(
    `SELECT s.branch_id, i.storage_key
     FROM screens s
     JOIN screen_images p ON p.screen_id = s.id
     JOIN menu_images i ON i.id = p.image_id
     WHERE s.branch_id IN (${marks(branchIds.length)})
     ORDER BY s.created_at ASC, p.sort_order ASC, i.created_at ASC`,
    branchIds,
  )
  for (const row of rows) {
    if (!result.has(row.branch_id)) result.set(row.branch_id, imageUrl(origin, row.storage_key, deps.config))
  }
  return result
}

export async function menuPreviews(deps: Deps, menuIds: string[], origin: string): Promise<Map<string, MenuPreview>> {
  const result = new Map<string, MenuPreview>()
  if (menuIds.length === 0) return result
  const rows = await deps.db.all<{ id: string; menu_id: string; storage_key: string }>(
    `SELECT id, menu_id, storage_key
     FROM menu_images
     WHERE menu_id IN (${marks(menuIds.length)})
     ORDER BY sort_order ASC, created_at ASC`,
    menuIds,
  )
  for (const row of rows) {
    const url = imageUrl(origin, row.storage_key, deps.config)
    const current = result.get(row.menu_id)
    if (!current) {
      result.set(row.menu_id, {
        thumbnailUrl: url,
        imageCount: 1,
        previewUrls: [url],
        images: [{ id: row.id, url }],
      })
    } else {
      current.imageCount += 1
      current.images.push({ id: row.id, url })
      if (current.previewUrls.length < 4) current.previewUrls.push(url)
    }
  }
  return result
}
