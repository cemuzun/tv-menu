export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message)
  }
}

const TOKEN_KEY = 'vitrin.token'

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token)
  else sessionStorage.removeItem(TOKEN_KEY)
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('authorization', `Bearer ${token}`)
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  const response = await fetch(path, { ...init, headers })
  const text = await response.text()
  const data = text ? (JSON.parse(text) as { error?: string; code?: string }) : {}
  if (!response.ok) {
    throw new ApiError(data.error || 'Request failed', data.code || 'HTTP', response.status)
  }
  return data as T
}

export type Account = {
  id: string
  email: string
  name: string
  role: 'SUPER_ADMIN' | 'OWNER' | 'BRANCH_MANAGER'
  businessId: string | null
  branchId?: string | null
  businessName?: string | null
  businessActive?: boolean | null
}

export type Screen = {
  id: string
  publicId: string
  name: string
  businessId: string | null
  businessName?: string | null
  businessActive?: boolean | null
  menuId: string | null
  menuName: string | null
  branchId: string | null
  orientation: 'landscape' | 'portrait'
  fit: 'contain' | 'cover'
  slideshowIntervalSec: number
  lastSeenAt: string | null
  online: boolean
  thumbnailUrl?: string | null
  pageCount?: number
}

export type Menu = {
  id: string
  businessId: string | null
  name: string
  mode: 'IMAGES' | 'TEMPLATE'
  slideshowIntervalSec: number
  title: string
  currency: string
  accentColor: string
  backgroundColor: string
  textColor: string
  showQr: boolean
  updatedAt: string
  thumbnailUrl?: string | null
  imageCount?: number
  previewUrls?: string[]
  images?: Array<{ id: string; url: string }>
}

export type MenuItem = {
  id: string
  category: string
  name: string
  description: string
  priceCents: number
  sortOrder: number
  available: boolean
}

export type MenuImage = {
  id: string
  url: string
  sortOrder: number
  screenIds?: string[]
}

export type Branch = {
  id: string
  businessId: string
  name: string
  address: string
  screenCount: number
  onlineCount: number
  offlineCount: number
  thumbnailUrl?: string | null
}

export type Me =
  | (Account & { role: 'SUPER_ADMIN' | 'OWNER' | 'BRANCH_MANAGER' })
  | { role: 'SCREEN'; screen: Screen }

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',')
}
