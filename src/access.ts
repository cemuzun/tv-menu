import type { Db } from './db.js'
import { HttpError } from './http.js'
import type { AuthToken, MenuRow, ScreenRow } from './types.js'

export function requireAuth(auth: AuthToken | null): AuthToken {
  if (!auth) throw new HttpError(401, 'Sign in required', 'UNAUTHORIZED')
  return auth
}

export function requireUser(auth: AuthToken | null): Extract<AuthToken, { typ: 'user' }> {
  const token = requireAuth(auth)
  if (token.typ !== 'user') throw new HttpError(403, 'Account login required', 'FORBIDDEN')
  return token
}

export function requireOwner(auth: AuthToken | null): Extract<AuthToken, { typ: 'user' }> {
  const user = requireUser(auth)
  if (user.role !== 'OWNER' || !user.businessId) throw new HttpError(403, 'Business account required', 'FORBIDDEN')
  return user
}

export function requireStaff(auth: AuthToken | null): Extract<AuthToken, { typ: 'user' }> {
  const user = requireUser(auth)
  if ((user.role !== 'OWNER' && user.role !== 'BRANCH_MANAGER') || !user.businessId) {
    throw new HttpError(403, 'Business account required', 'FORBIDDEN')
  }
  return user
}

export function scopedBusinessId(auth: AuthToken | null, requested?: string | null): string {
  const user = requireUser(auth)
  if (user.role === 'SUPER_ADMIN') {
    if (!requested) throw new HttpError(400, 'Choose a business first', 'BUSINESS_REQUIRED')
    return requested
  }
  if ((user.role !== 'OWNER' && user.role !== 'BRANCH_MANAGER') || !user.businessId) {
    throw new HttpError(403, 'Business account required', 'FORBIDDEN')
  }
  if (requested && requested !== user.businessId) throw new HttpError(403, 'Business account required', 'FORBIDDEN')
  return user.businessId
}

export function requireSuper(auth: AuthToken | null): Extract<AuthToken, { typ: 'user' }> {
  const user = requireUser(auth)
  if (user.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Super admin required', 'FORBIDDEN')
  return user
}

export async function loadScreen(db: Db, id: string): Promise<ScreenRow> {
  const screen = await db.get<ScreenRow>('SELECT * FROM screens WHERE id = ?', [id])
  if (!screen) throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
  return screen
}

export async function assertScreenAccess(db: Db, auth: AuthToken | null, screenId: string): Promise<ScreenRow> {
  const token = requireAuth(auth)
  const screen = await loadScreen(db, screenId)
  if (token.typ === 'user' && token.role === 'SUPER_ADMIN') return screen
  if (token.typ === 'user' && token.role === 'OWNER' && token.businessId && token.businessId === screen.business_id) {
    return screen
  }
  if (
    token.typ === 'user' &&
    token.role === 'BRANCH_MANAGER' &&
    token.businessId &&
    token.businessId === screen.business_id &&
    token.branchId &&
    token.branchId === screen.branch_id
  ) {
    return screen
  }
  if (token.typ === 'screen' && token.sub === screen.id) return screen
  throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
}

export async function loadMenu(db: Db, id: string): Promise<MenuRow> {
  const menu = await db.get<MenuRow>('SELECT * FROM menus WHERE id = ?', [id])
  if (!menu) throw new HttpError(404, 'Menu not found', 'NOT_FOUND')
  return menu
}

export async function assertMenuAccess(db: Db, auth: AuthToken | null, menuId: string): Promise<MenuRow> {
  const token = requireAuth(auth)
  const menu = await loadMenu(db, menuId)
  if (token.typ === 'user' && token.role === 'SUPER_ADMIN') return menu
  if (
    token.typ === 'user' &&
    (token.role === 'OWNER' || token.role === 'BRANCH_MANAGER') &&
    token.businessId &&
    token.businessId === menu.business_id
  ) {
    return menu
  }
  if (token.typ === 'screen') {
    const screen = await db.get<{ menu_id: string | null }>('SELECT menu_id FROM screens WHERE id = ?', [token.sub])
    if (screen?.menu_id === menu.id) return menu
  }
  throw new HttpError(404, 'Menu not found', 'NOT_FOUND')
}

export async function businessIsActive(db: Db, businessId: string | null): Promise<boolean> {
  if (!businessId) return true
  const business = await db.get<{ active: number }>('SELECT active FROM businesses WHERE id = ?', [businessId])
  return Boolean(business && business.active === 1)
}
