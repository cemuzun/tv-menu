import type { Context, Hono } from 'hono'
import { createBusinessWithOwner } from '../accounts.js'
import { requireSuper, requireUser } from '../access.js'
import { hashPassword } from '../crypto.js'
import { originOf, type AppVars, type Deps } from '../deps.js'
import { HttpError } from '../http.js'
import { publishBusinessScreens } from '../publish.js'
import type { BusinessRow } from '../types.js'
import { asObject, boolOf, emailOf, optionalString, requiredString, userPassword } from '../validate.js'

async function readJson(c: Context): Promise<Record<string, unknown>> {
  try {
    return asObject(await c.req.json())
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'Expected JSON', 'BAD_JSON')
  }
}

export function registerBusinesses(app: Hono<{ Variables: AppVars }>, deps: Deps): void {
  app.get('/api/businesses', async (c) => {
    requireSuper(c.get('auth'))
    const rows = await deps.db.all<BusinessRow>('SELECT * FROM businesses ORDER BY created_at DESC')
    const businesses = []
    for (const business of rows) {
      const owner = await deps.db.get<{ id: string; email: string; name: string }>(
        "SELECT id, email, name FROM users WHERE business_id = ? AND role = 'OWNER' ORDER BY created_at ASC LIMIT 1",
        [business.id],
      )
      const screens = await deps.db.get<{ count: number }>(
        `SELECT COUNT(DISTINCT s.id) AS count
         FROM screens s
         LEFT JOIN branches br ON br.id = s.branch_id
         WHERE s.business_id = ? OR br.business_id = ?`,
        [business.id, business.id],
      )
      businesses.push({
        id: business.id,
        name: business.name,
        slug: business.slug,
        active: business.active === 1,
        createdAt: business.created_at,
        ownerId: owner?.id ?? null,
        ownerEmail: owner?.email ?? null,
        ownerName: owner?.name ?? null,
        screenCount: screens?.count ?? 0,
      })
    }
    return c.json({ businesses })
  })

  app.post('/api/businesses', async (c) => {
    requireSuper(c.get('auth'))
    const body = await readJson(c)
    const created = await createBusinessWithOwner(deps, {
      businessName: requiredString(body, 'name', 80),
      ownerName: requiredString(body, 'ownerName', 80),
      email: emailOf({ ...body, email: body.ownerEmail }),
      password: userPassword(body, 'ownerPassword'),
    })
    return c.json({ id: created.businessId }, 201)
  })

  app.patch('/api/businesses/:id', async (c) => {
    requireSuper(c.get('auth'))
    const business = await deps.db.get<BusinessRow>('SELECT * FROM businesses WHERE id = ?', [c.req.param('id')])
    if (!business) throw new HttpError(404, 'Business not found', 'NOT_FOUND')
    const body = await readJson(c)
    const name = optionalString(body, 'name', 80)
    const active = body.active === undefined ? business.active === 1 : boolOf(body.active)
    await deps.db.run('UPDATE businesses SET name = ?, active = ? WHERE id = ?', [
      name && name.length > 0 ? name : business.name,
      active ? 1 : 0,
      business.id,
    ])
    if ((business.active === 1) !== active) {
      await publishBusinessScreens(deps, business.id, originOf(c, deps.config))
    }
    return c.json({ id: business.id, name: name && name.length > 0 ? name : business.name, active })
  })

  app.get('/api/businesses/:id/users', async (c) => {
    const auth = requireUser(c.get('auth'))
    const business = await deps.db.get<BusinessRow>('SELECT * FROM businesses WHERE id = ?', [c.req.param('id')])
    if (!business) throw new HttpError(404, 'Business not found', 'NOT_FOUND')
    if (auth.role !== 'SUPER_ADMIN' && !(auth.role === 'OWNER' && auth.businessId === business.id)) {
      throw new HttpError(403, 'You cannot list these users', 'FORBIDDEN')
    }
    const users = await deps.db.all<{ id: string; email: string; name: string; role: string; branch_id: string | null }>(
      'SELECT id, email, name, role, branch_id FROM users WHERE business_id = ? ORDER BY created_at ASC',
      [business.id],
    )
    return c.json({
      users: users.map((user) => ({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        branchId: user.branch_id,
      })),
    })
  })

  app.post('/api/users/:id/password', async (c) => {
    const auth = requireUser(c.get('auth'))
    const user = await manageableUser(deps, auth, c.req.param('id'))
    const body = await readJson(c)
    const password = userPassword(body, 'password')
    await deps.db.run('UPDATE users SET password_hash = ? WHERE id = ?', [
      await hashPassword(password, deps.config.jwtSecret),
      user.id,
    ])
    return c.json({ ok: true })
  })

  app.patch('/api/users/:id', async (c) => {
    const auth = requireUser(c.get('auth'))
    const user = await manageableUser(deps, auth, c.req.param('id'))
    const body = await readJson(c)
    const email = emailOf(body)
    const taken = await deps.db.get<{ id: string }>('SELECT id FROM users WHERE email = ? AND id <> ?', [email, user.id])
    if (taken) throw new HttpError(409, 'An account with this email already exists', 'EMAIL_TAKEN')
    await deps.db.run('UPDATE users SET email = ? WHERE id = ?', [email, user.id])
    return c.json({ id: user.id, email, name: user.name, role: user.role })
  })
}

async function manageableUser(
  deps: Deps,
  auth: ReturnType<typeof requireUser>,
  userId: string,
): Promise<{ id: string; email: string; name: string; role: string; business_id: string | null }> {
  const user = await deps.db.get<{ id: string; email: string; name: string; role: string; business_id: string | null }>(
    'SELECT id, email, name, role, business_id FROM users WHERE id = ?',
    [userId],
  )
  if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND')
  if (user.role === 'SUPER_ADMIN') throw new HttpError(403, 'The super admin password is not changed here', 'FORBIDDEN')
  if (auth.role === 'SUPER_ADMIN') {
    if (user.role !== 'OWNER' && user.role !== 'BRANCH_MANAGER') {
      throw new HttpError(403, 'You cannot change this account', 'FORBIDDEN')
    }
    return user
  }
  if (auth.role === 'OWNER' && user.role === 'BRANCH_MANAGER' && user.business_id && user.business_id === auth.businessId) {
    return user
  }
  throw new HttpError(403, 'You cannot change this account', 'FORBIDDEN')
}
