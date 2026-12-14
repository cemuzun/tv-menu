import { editUrl, imageUrl, manifestUrl, type Deps } from './deps.js'
import type { Manifest, MenuImageRow, MenuItemRow, MenuRow, ScreenRow } from './types.js'

function screenKey(publicId: string): string {
  return `screens/${publicId}/manifest.json`
}

export async function writeManifest(deps: Deps, publicId: string, manifest: Manifest): Promise<void> {
  const body = new TextEncoder().encode(JSON.stringify(manifest))
  await deps.media.put(screenKey(publicId), body, 'application/json', 'no-cache')
}

export async function publishScreenById(deps: Deps, screenId: string, origin: string): Promise<void> {
  const screen = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE id = ?', [screenId])
  if (!screen) return
  await publishScreenRow(deps, screen, origin)
}

export async function publishScreenRow(deps: Deps, screen: ScreenRow, origin: string): Promise<void> {
  let suspended = false
  if (screen.business_id) {
    const business = await deps.db.get<{ active: number }>('SELECT active FROM businesses WHERE id = ?', [
      screen.business_id,
    ])
    suspended = !business || business.active !== 1
  }
  const menu = screen.menu_id
    ? await deps.db.get<MenuRow>('SELECT * FROM menus WHERE id = ?', [screen.menu_id])
    : undefined
  const playlist = await deps.db.all<MenuImageRow & { place_order: number }>(
    `SELECT i.*, p.sort_order AS place_order
     FROM screen_images p
     JOIN menu_images i ON i.id = p.image_id
     WHERE p.screen_id = ?
     ORDER BY p.sort_order ASC, i.created_at ASC`,
    [screen.id],
  )
  const images =
    playlist.length > 0
      ? playlist
      : menu && menu.mode !== 'IMAGES'
        ? await deps.db.all<MenuImageRow>(
            'SELECT * FROM menu_images WHERE menu_id = ? ORDER BY sort_order ASC, created_at ASC',
            [menu.id],
          )
        : []
  const items = menu
    ? await deps.db.all<MenuItemRow>(
        'SELECT * FROM menu_items WHERE menu_id = ? ORDER BY sort_order ASC, name ASC',
        [menu.id],
      )
    : []
  const revision = [
    screen.updated_at,
    menu?.updated_at ?? '',
    suspended ? 'suspended' : 'active',
    screen.orientation,
    screen.fit === 'cover' ? 'cover' : 'contain',
    screen.name,
    String(screen.slideshow_interval_sec || 10),
    screen.branch_id ?? '',
    images.map((image) => image.id).join(','),
  ].join('|')
  const manifest: Manifest = {
    revision,
    removed: false,
    suspended,
    pollIntervalMs: deps.config.pollIntervalMs,
    heartbeatMs: deps.config.heartbeatMs,
    manifestUrl: manifestUrl(origin, screen.public_id, deps.config),
    editUrl: editUrl(origin, screen.public_id),
    screen: {
      publicId: screen.public_id,
      name: screen.name,
      orientation: screen.orientation,
      fit: screen.fit === 'cover' ? 'cover' : 'contain',
      showQr: playlist.length > 0 ? false : menu ? menu.show_qr === 1 : true,
      slideshowIntervalSec: screen.slideshow_interval_sec || 10,
    },
    menu:
      menu && !suspended
        ? {
            id: menu.id,
            name: menu.name,
            mode: playlist.length > 0 ? 'IMAGES' : menu.mode,
            slideshowIntervalSec: screen.slideshow_interval_sec || 10,
            title: menu.title,
            currency: menu.currency,
            accentColor: menu.accent_color,
            backgroundColor: menu.background_color,
            textColor: menu.text_color,
            images: images.map((image, index) => {
              const placed = image as MenuImageRow & { place_order?: number }
              return {
                id: image.id,
                url: imageUrl(origin, image.storage_key, deps.config),
                sortOrder: typeof placed.place_order === 'number' ? placed.place_order : index,
              }
            }),
            items: (playlist.length > 0 ? [] : items).map((item) => ({
              id: item.id,
              category: item.category,
              name: item.name,
              description: item.description,
              priceCents: item.price_cents,
              available: item.available === 1,
              sortOrder: item.sort_order,
            })),
          }
        : null,
  }
  await writeManifest(deps, screen.public_id, manifest)
  await notify(deps, screen.public_id)
}

export async function publishRemoved(deps: Deps, publicId: string, origin: string): Promise<void> {
  const manifest: Manifest = {
    revision: new Date().toISOString(),
    removed: true,
    suspended: false,
    pollIntervalMs: deps.config.pollIntervalMs,
    heartbeatMs: deps.config.heartbeatMs,
    manifestUrl: manifestUrl(origin, publicId, deps.config),
    editUrl: editUrl(origin, publicId),
    screen: null,
    menu: null,
  }
  await writeManifest(deps, publicId, manifest)
  await notify(deps, publicId)
}

async function notify(deps: Deps, publicId: string): Promise<void> {
  if (!deps.notify) return
  try {
    await deps.notify(publicId)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'notify failed'
    console.log(JSON.stringify({ level: 'warn', msg: message }))
  }
}

export async function publishMenuScreens(deps: Deps, menuId: string, origin: string): Promise<void> {
  const screens = await deps.db.all<{ id: string }>('SELECT id FROM screens WHERE menu_id = ?', [menuId])
  for (const screen of screens) await publishScreenById(deps, screen.id, origin)
}

export async function publishBusinessScreens(deps: Deps, businessId: string, origin: string): Promise<void> {
  const screens = await deps.db.all<{ id: string }>('SELECT id FROM screens WHERE business_id = ?', [businessId])
  for (const screen of screens) await publishScreenById(deps, screen.id, origin)
}
