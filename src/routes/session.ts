import { setCookie } from 'hono/cookie'
import type { Context, Hono } from 'hono'
import { createBusinessWithOwner } from '../accounts.js'
import { assertScreenAccess } from '../access.js'
import { normalizeCode, signJwt, verifyPassword } from '../crypto.js'
import type { AppVars, Deps } from '../deps.js'
import { HttpError } from '../http.js'
import { userJson, screenJson } from '../present.js'
import type { ScreenRow, UserRow } from '../types.js'
import { asObject, emailOf, requiredString, userPassword } from '../validate.js'
import type { RateLimiter } from './rate.js'

const MONTH = 60 * 60 * 24 * 30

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

function cookieSecure(c: Context, deps: Deps): boolean {
  return deps.config.cookieSecure || new URL(c.req.url).protocol === 'https:'
}

async function issueUser(c: Context, deps: Deps, user: UserRow): Promise<string> {
  const token = await signJwt(
    {
      typ: 'user',
      sub: user.id,
      role: user.role,
      businessId: user.business_id,
      exp: Math.floor(Date.now() / 1000) + MONTH,
    },
    deps.config.jwtSecret,
  )
  setCookie(c, 'vitrin_session', token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: cookieSecure(c, deps),
    path: '/',
    maxAge: MONTH,
  })
  return token
}

export function registerSession(app: Hono<{ Variables: AppVars }>, deps: Deps, limit: RateLimiter): void {
  app.post('/api/auth/signup', async (c) => {
    limit(c, 'signup', 10, 60 * 60 * 1000)
    const body = await readJson(c)
    const created = await createBusinessWithOwner(deps, {
      businessName: requiredString(body, 'businessName', 80),
      ownerName: requiredString(body, 'name', 80),
      email: emailOf(body),
      password: userPassword(body),
    })
    const user = await deps.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [created.userId])
    if (!user) throw new HttpError(500, 'Account was not created', 'INTERNAL')
    const token = await issueUser(c, deps, user)
    return c.json({ token, user: userJson(user) })
  })

  app.post('/api/auth/login', async (c) => {
    limit(c, 'login', 20, 10 * 60 * 1000)
    const body = await readJson(c)
    const email = emailOf(body)
    const password = userPassword(body)
    const user = await deps.db.get<UserRow>('SELECT * FROM users WHERE email = ?', [email])
    const ok = user ? await verifyPassword(password, user.password_hash, deps.config.jwtSecret) : false
    if (!user || !ok) throw new HttpError(401, 'Email or password is wrong', 'BAD_LOGIN')
    const token = await issueUser(c, deps, user)
    return c.json({ token, user: userJson(user) })
  })

  app.post('/api/auth/logout', (c) => {
    setCookie(c, 'vitrin_session', '', {
      httpOnly: true,
      sameSite: 'Lax',
      secure: cookieSecure(c, deps),
      path: '/',
      maxAge: 0,
    })
    return c.json({ ok: true })
  })

  app.get('/api/auth/me', async (c) => {
    const auth = c.get('auth')
    if (!auth) return c.json({ user: null })
    if (auth.typ === 'user') {
      const user = await deps.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [auth.sub])
      if (!user) return c.json({ user: null })
      let business: { id: string; name: string; active: number } | undefined
      if (user.business_id) {
        business = await deps.db.get('SELECT id, name, active FROM businesses WHERE id = ?', [user.business_id])
      }
      return c.json({
        user: {
          ...userJson(user),
          businessName: business?.name ?? null,
          businessActive: business ? business.active === 1 : null,
        },
      })
    }
    const screen = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE id = ?', [auth.sub])
    if (!screen) return c.json({ user: null })
    const menuName = screen.menu_id
      ? ((await deps.db.get<{ name: string }>('SELECT name FROM menus WHERE id = ?', [screen.menu_id]))?.name ?? null)
      : null
    return c.json({ user: { role: 'SCREEN', screen: screenJson(screen, menuName) } })
  })

  app.post('/api/screen-auth/login', async (c) => {
    limit(c, 'screen-login', 30, 10 * 60 * 1000)
    const body = await readJson(c)
    const publicId = normalizeCode(requiredString(body, 'publicId', 20))
    const password = requiredString(body, 'password', 20)
    if (!publicId) throw new HttpError(401, 'Screen ID or password is wrong', 'BAD_LOGIN')
    const screen = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE public_id = ?', [publicId])
    const ok = screen ? await verifyPassword(password, screen.password_hash, deps.config.jwtSecret) : false
    if (!screen || !ok) throw new HttpError(401, 'Screen ID or password is wrong', 'BAD_LOGIN')
    const token = await signJwt(
      { typ: 'screen', sub: screen.id, publicId: screen.public_id, exp: Math.floor(Date.now() / 1000) + MONTH },
      deps.config.jwtSecret,
    )
    setCookie(c, 'vitrin_session', token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: cookieSecure(c, deps),
      path: '/',
      maxAge: MONTH,
    })
    const menuName = screen.menu_id
      ? ((await deps.db.get<{ name: string }>('SELECT name FROM menus WHERE id = ?', [screen.menu_id]))?.name ?? null)
      : null
    return c.json({ token, screen: screenJson(screen, menuName) })
  })

  app.get('/api/tv/:publicId', async (c) => {
    const publicId = normalizeCode(c.req.param('publicId'))
    if (!publicId) throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
    const screen = await deps.db.get<ScreenRow>('SELECT * FROM screens WHERE public_id = ?', [publicId])
    if (!screen) throw new HttpError(404, 'Screen not found', 'NOT_FOUND')
    return c.json({
      publicId: screen.public_id,
      name: screen.name,
      claimed: Boolean(screen.business_id),
    })
  })

  app.get('/api/screens/:id', async (c) => {
    const screen = await assertScreenAccess(deps.db, c.get('auth'), c.req.param('id'))
    const menuName = screen.menu_id
      ? ((await deps.db.get<{ name: string }>('SELECT name FROM menus WHERE id = ?', [screen.menu_id]))?.name ?? null)
      : null
    return c.json({ screen: screenJson(screen, menuName) })
  })
}
