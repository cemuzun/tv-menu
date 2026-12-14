export type UserRole = 'SUPER_ADMIN' | 'OWNER' | 'BRANCH_MANAGER'
export type MenuMode = 'IMAGES' | 'TEMPLATE'
export type Orientation = 'landscape' | 'portrait'
export type Fit = 'contain' | 'cover'

export type UserToken = {
  typ: 'user'
  sub: string
  role: UserRole
  businessId: string | null
  branchId: string | null
  exp: number
}

export type ScreenToken = {
  typ: 'screen'
  sub: string
  publicId: string
  exp: number
}

export type AuthToken = UserToken | ScreenToken

export type BusinessRow = {
  id: string
  name: string
  slug: string
  active: number
  created_at: string
}

export type BranchRow = {
  id: string
  business_id: string
  name: string
  address: string
  created_at: string
}

export type UserRow = {
  id: string
  email: string
  password_hash: string
  name: string
  role: UserRole
  business_id: string | null
  branch_id: string | null
  created_at: string
}

export type MenuRow = {
  id: string
  business_id: string | null
  name: string
  mode: MenuMode
  slideshow_interval_sec: number
  title: string
  currency: string
  accent_color: string
  background_color: string
  text_color: string
  show_qr: number
  updated_at: string
  created_at: string
}

export type ScreenRow = {
  id: string
  public_id: string
  password_hash: string
  device_token_hash: string
  business_id: string | null
  name: string
  menu_id: string | null
  branch_id: string | null
  orientation: Orientation
  fit: Fit
  slideshow_interval_sec: number
  connected: number
  last_seen_at: string | null
  updated_at: string
  created_at: string
}

export type MenuImageRow = {
  id: string
  menu_id: string
  storage_key: string
  mime_type: string
  sort_order: number
  created_at: string
}

export type MenuItemRow = {
  id: string
  menu_id: string
  category: string
  name: string
  description: string
  price_cents: number
  sort_order: number
  available: number
}

export type ManifestImage = {
  id: string
  url: string
  sortOrder: number
}

export type ManifestItem = {
  id: string
  category: string
  name: string
  description: string
  priceCents: number
  available: boolean
  sortOrder: number
}

export type Manifest = {
  revision: string
  removed: boolean
  suspended: boolean
  pollIntervalMs: number
  heartbeatMs: number
  manifestUrl: string
  editUrl: string
  screen: {
    publicId: string
    name: string
    orientation: Orientation
    fit: Fit
    showQr: boolean
    slideshowIntervalSec: number
  } | null
  menu: {
    id: string
    name: string
    mode: MenuMode
    slideshowIntervalSec: number
    title: string
    currency: string
    accentColor: string
    backgroundColor: string
    textColor: string
    images: ManifestImage[]
    items: ManifestItem[]
  } | null
}

export type Config = {
  jwtSecret: string
  superAdminEmail: string
  superAdminPassword: string | null
  superAdminName: string
  seedDemo: boolean
  publicBaseUrl: string | null
  r2PublicBaseUrl: string | null
  pollIntervalMs: number
  heartbeatMs: number
  cookieSecure: boolean
}

export const ONLINE_WITHIN_MS = 16 * 60 * 1000
export const SEEN_WRITE_INTERVAL_MS = 60_000
export const PBKDF2_ITERATIONS = 15_000
export const MAX_UPLOAD_BYTES = 6_000_000
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
