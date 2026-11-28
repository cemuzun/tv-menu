import type { Context, Hono } from 'hono'
import { createBusinessWithOwner } from '../accounts.js'
import { requireSuper } from '../access.js'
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
      const owner = await deps.db.get<{ email: string; name: string }>(
        "SELECT email, name FROM users WHERE business_id = ? AND role = 'OWNER' ORDER BY created_at ASC LIMIT 1",
        [business.id],
      )
      const screens = await deps.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM screens WHERE business_id = ?', [
        business.id,
      ])
      businesses.push({
        id: business.id,
        name: business.name,
        slug: business.slug,
        active: business.active === 1,
        createdAt: business.created_at,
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
    requireSuper(c.get('auth'))
    const business = await deps.db.get<BusinessRow>('SELECT * FROM businesses WHERE id = ?', [c.req.param('id')])
    if (!business) throw new HttpError(404, 'Business not found', 'NOT_FOUND')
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
}
