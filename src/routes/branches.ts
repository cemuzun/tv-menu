import type { Context, Hono } from 'hono'
import { hashPassword } from '../crypto.js'
import { requireOwner, requireStaff } from '../access.js'
import { originOf, type AppVars, type Deps } from '../deps.js'
import { HttpError } from '../http.js'
import { publishScreenById } from '../publish.js'
import type { BranchRow } from '../types.js'
import { asObject, emailOf, optionalString, requiredString, userPassword } from '../validate.js'

async function readJson(c: Context): Promise<Record<string, unknown>> {
  try {
    return asObject(await c.req.json())
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'Expected JSON', 'BAD_JSON')
  }
}

function branchJson(branch: BranchRow, counts: { screens: number; online: number }) {
  return {
    id: branch.id,
    businessId: branch.business_id,
    name: branch.name,
    address: branch.address,
    createdAt: branch.created_at,
    screenCount: counts.screens,
    onlineCount: counts.online,
    offlineCount: Math.max(0, counts.screens - counts.online),
  }
}

async function counts(deps: Deps, branchId: string): Promise<{ screens: number; online: number }> {
  const rows = await deps.db.all<{ connected: number; last_seen_at: string | null }>(
    'SELECT connected, last_seen_at FROM screens WHERE branch_id = ?',
    [branchId],
  )
  const now = Date.now()
  let online = 0
  for (const row of rows) {
    const seen = row.last_seen_at ? Date.parse(row.last_seen_at) : Number.NaN
    if (row.connected === 1 || (Number.isFinite(seen) && now - seen < 16 * 60 * 1000)) online += 1
  }
  return { screens: rows.length, online }
}

async function loadBranch(deps: Deps, id: string, businessId: string): Promise<BranchRow> {
  const branch = await deps.db.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [id])
  if (!branch || branch.business_id !== businessId) throw new HttpError(404, 'Branch not found', 'NOT_FOUND')
  return branch
}

export function registerBranches(app: Hono<{ Variables: AppVars }>, deps: Deps): void {
  app.get('/api/branches', async (c) => {
    const staff = requireStaff(c.get('auth'))
    const rows = staff.role === 'BRANCH_MANAGER' && staff.branchId
      ? await deps.db.all<BranchRow>('SELECT * FROM branches WHERE id = ? AND business_id = ? ORDER BY created_at ASC', [
          staff.branchId,
          staff.businessId,
        ])
      : await deps.db.all<BranchRow>('SELECT * FROM branches WHERE business_id = ? ORDER BY created_at ASC', [
          staff.businessId,
        ])
    const branches = []
    for (const branch of rows) branches.push(branchJson(branch, await counts(deps, branch.id)))
    return c.json({ branches })
  })

  app.post('/api/branches', async (c) => {
    const owner = requireOwner(c.get('auth'))
    const body = await readJson(c)
    const name = requiredString(body, 'name', 80)
    const address = optionalString(body, 'address', 160) ?? ''
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await deps.db.run('INSERT INTO branches (id, business_id, name, address, created_at) VALUES (?, ?, ?, ?, ?)', [
      id,
      owner.businessId,
      name,
      address,
      now,
    ])
    const branch = await deps.db.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [id])
    if (!branch) throw new HttpError(500, 'Branch was not created', 'INTERNAL')
    return c.json({ branch: branchJson(branch, { screens: 0, online: 0 }) }, 201)
  })

  app.patch('/api/branches/:id', async (c) => {
    const owner = requireOwner(c.get('auth'))
    const branch = await loadBranch(deps, c.req.param('id'), owner.businessId ?? '')
    const body = await readJson(c)
    const name = optionalString(body, 'name', 80)
    const address = optionalString(body, 'address', 160)
    await deps.db.run('UPDATE branches SET name = ?, address = ? WHERE id = ?', [
      name && name.length > 0 ? name : branch.name,
      address === undefined ? branch.address : address,
      branch.id,
    ])
    const updated = await deps.db.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [branch.id])
    if (!updated) throw new HttpError(404, 'Branch not found', 'NOT_FOUND')
    return c.json({ branch: branchJson(updated, await counts(deps, updated.id)) })
  })

  app.delete('/api/branches/:id', async (c) => {
    const owner = requireOwner(c.get('auth'))
    const branch = await loadBranch(deps, c.req.param('id'), owner.businessId ?? '')
    const used = await deps.db.get<{ id: string }>('SELECT id FROM screens WHERE branch_id = ?', [branch.id])
    if (used) throw new HttpError(409, 'Move or remove this branch’s screens first', 'BRANCH_IN_USE')
    await deps.db.run('DELETE FROM branches WHERE id = ?', [branch.id])
    return c.json({ ok: true })
  })

  app.post('/api/branches/assign-all', async (c) => {
    const owner = requireOwner(c.get('auth'))
    const body = await readJson(c)
    const menuId = requiredString(body, 'menuId', 80)
    const menu = await deps.db.get<{ id: string; business_id: string | null }>('SELECT id, business_id FROM menus WHERE id = ?', [
      menuId,
    ])
    if (!menu || menu.business_id !== owner.businessId) throw new HttpError(404, 'Menu not found', 'NOT_FOUND')
    const screens = await deps.db.all<{ id: string }>('SELECT id FROM screens WHERE business_id = ?', [owner.businessId])
    const now = new Date().toISOString()
    await deps.db.run('UPDATE screens SET menu_id = ?, updated_at = ? WHERE business_id = ?', [menu.id, now, owner.businessId])
    const origin = originOf(c, deps.config)
    for (const screen of screens) await publishScreenById(deps, screen.id, origin)
    return c.json({ updated: screens.length })
  })

  app.post('/api/branches/:id/assign', async (c) => {
    const staff = requireStaff(c.get('auth'))
    const branch = await loadBranch(deps, c.req.param('id'), staff.businessId ?? '')
    if (staff.role === 'BRANCH_MANAGER' && staff.branchId !== branch.id) {
      throw new HttpError(403, 'You can update only your branch', 'FORBIDDEN')
    }
    const body = await readJson(c)
    const menuId = requiredString(body, 'menuId', 80)
    const menu = await deps.db.get<{ id: string; business_id: string | null }>('SELECT id, business_id FROM menus WHERE id = ?', [
      menuId,
    ])
    if (!menu || menu.business_id !== staff.businessId) throw new HttpError(404, 'Menu not found', 'NOT_FOUND')
    const screens = await deps.db.all<{ id: string }>('SELECT id FROM screens WHERE branch_id = ?', [branch.id])
    const now = new Date().toISOString()
    await deps.db.run('UPDATE screens SET menu_id = ?, updated_at = ? WHERE branch_id = ?', [menu.id, now, branch.id])
    const origin = originOf(c, deps.config)
    for (const screen of screens) await publishScreenById(deps, screen.id, origin)
    return c.json({ updated: screens.length })
  })

  app.post('/api/branches/:id/managers', async (c) => {
    const owner = requireOwner(c.get('auth'))
    const branch = await loadBranch(deps, c.req.param('id'), owner.businessId ?? '')
    const body = await readJson(c)
    const email = emailOf(body)
    const taken = await deps.db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email])
    if (taken) throw new HttpError(409, 'An account with this email already exists', 'EMAIL_TAKEN')
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await deps.db.run(
      'INSERT INTO users (id, email, password_hash, name, role, business_id, branch_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        id,
        email,
        await hashPassword(userPassword(body), deps.config.jwtSecret),
        requiredString(body, 'name', 80),
        'BRANCH_MANAGER',
        owner.businessId,
        branch.id,
        now,
      ],
    )
    return c.json({ id, email, branchId: branch.id }, 201)
  })
}
