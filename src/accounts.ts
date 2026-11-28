import { hashPassword } from './crypto.js'
import type { Deps } from './deps.js'
import { HttpError } from './http.js'
import { slugify } from './validate.js'

export async function createBusinessWithOwner(
  deps: Deps,
  input: { businessName: string; ownerName: string; email: string; password: string },
): Promise<{ businessId: string; userId: string }> {
  const email = input.email.toLowerCase()
  const taken = await deps.db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email])
  if (taken) throw new HttpError(409, 'An account with this email already exists', 'EMAIL_TAKEN')
  const now = new Date().toISOString()
  const businessId = crypto.randomUUID()
  const userId = crypto.randomUUID()
  let slug = slugify(input.businessName)
  for (let n = 2; n < 50; n += 1) {
    const clash = await deps.db.get<{ id: string }>('SELECT id FROM businesses WHERE slug = ?', [slug])
    if (!clash) break
    slug = `${slugify(input.businessName).slice(0, 40)}-${n}`
  }
  await deps.db.run('INSERT INTO businesses (id, name, slug, active, created_at) VALUES (?, ?, ?, 1, ?)', [
    businessId,
    input.businessName,
    slug,
    now,
  ])
  await deps.db.run(
    'INSERT INTO users (id, email, password_hash, name, role, business_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [userId, email, await hashPassword(input.password, deps.config.jwtSecret), input.ownerName, 'OWNER', businessId, now],
  )
  return { businessId, userId }
}
