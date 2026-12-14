import { ONLINE_WITHIN_MS, type MenuImageRow, type MenuItemRow, type MenuRow, type ScreenRow, type UserRow } from './types.js'

export function userJson(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    businessId: user.business_id,
    branchId: user.branch_id,
  }
}

export function menuJson(menu: MenuRow) {
  return {
    id: menu.id,
    businessId: menu.business_id,
    name: menu.name,
    mode: menu.mode,
    slideshowIntervalSec: menu.slideshow_interval_sec,
    title: menu.title,
    currency: menu.currency,
    accentColor: menu.accent_color,
    backgroundColor: menu.background_color,
    textColor: menu.text_color,
    showQr: menu.show_qr === 1,
    updatedAt: menu.updated_at,
  }
}

export function itemJson(item: MenuItemRow) {
  return {
    id: item.id,
    category: item.category,
    name: item.name,
    description: item.description,
    priceCents: item.price_cents,
    sortOrder: item.sort_order,
    available: item.available === 1,
  }
}

export function imageJson(image: MenuImageRow, url: string, screenIds: string[] = []) {
  return {
    id: image.id,
    url,
    sortOrder: image.sort_order,
    mimeType: image.mime_type,
    screenIds,
  }
}

export function screenJson(screen: ScreenRow, menuName: string | null, now = Date.now()) {
  const seen = screen.last_seen_at ? Date.parse(screen.last_seen_at) : Number.NaN
  return {
    id: screen.id,
    publicId: screen.public_id,
    name: screen.name,
    businessId: screen.business_id,
    menuId: screen.menu_id,
    menuName,
    branchId: screen.branch_id,
    orientation: screen.orientation,
    fit: screen.fit === 'cover' ? 'cover' : 'contain',
    slideshowIntervalSec: screen.slideshow_interval_sec || 10,
    lastSeenAt: screen.last_seen_at,
    online: screen.connected === 1 || (Number.isFinite(seen) && now - seen < ONLINE_WITHIN_MS),
    createdAt: screen.created_at,
  }
}
