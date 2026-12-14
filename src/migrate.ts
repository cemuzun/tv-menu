import { randomDigits } from './crypto.js'
import type { Db } from './db.js'

const EXTRA = [
  `CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL,
    name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (business_id) REFERENCES businesses(id)
  )`,
  `CREATE TABLE IF NOT EXISTS login_guards (
    scope TEXT NOT NULL,
    subject TEXT NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (scope, subject)
  )`,
  'ALTER TABLE screens ADD COLUMN branch_id TEXT',
  'ALTER TABLE screens ADD COLUMN slideshow_interval_sec INTEGER NOT NULL DEFAULT 10',
  'ALTER TABLE screens ADD COLUMN connected INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE screens ADD COLUMN fit TEXT NOT NULL DEFAULT 'contain'",
  'ALTER TABLE users ADD COLUMN branch_id TEXT',
  'CREATE INDEX IF NOT EXISTS idx_branches_business ON branches(business_id)',
  'CREATE INDEX IF NOT EXISTS idx_screens_branch ON screens(branch_id)',
  `CREATE TABLE IF NOT EXISTS screen_images (
    screen_id TEXT NOT NULL,
    image_id TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    PRIMARY KEY (screen_id, image_id)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_screen_images_image ON screen_images(image_id)',
  `CREATE TABLE IF NOT EXISTS app_flags (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
]

function ended(sql: string): string {
  const trimmed = sql.trim()
  return trimmed.endsWith(';') ? trimmed : `${trimmed};`
}

export async function migrate(db: Db): Promise<void> {
  for (const sql of EXTRA) {
    try {
      await db.exec(ended(sql))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!/duplicate column/i.test(message)) throw error
    }
  }
  await remapLegacyScreenIds(db)
  await attachOrphanScreens(db)
  await backfillScreenImages(db)
  await backfillImagePlaylists(db)
}

async function backfillImagePlaylists(db: Db): Promise<void> {
  const done = await db.get<{ key: string }>("SELECT key FROM app_flags WHERE key = 'image_playlist_v1'")
  if (done) return
  await db.exec(
    `INSERT INTO screen_images (screen_id, image_id, sort_order)
     SELECT s.id, i.id, i.sort_order
     FROM screens s
     JOIN menus m ON m.id = s.menu_id AND m.mode = 'IMAGES'
     JOIN menu_images i ON i.menu_id = m.id
     WHERE NOT EXISTS (SELECT 1 FROM screen_images p WHERE p.screen_id = s.id)`,
  )
  await db.run("INSERT INTO app_flags (key, value) VALUES ('image_playlist_v1', '1')")
}

async function backfillScreenImages(db: Db): Promise<void> {
  const existing = await db.get<{ screen_id: string }>('SELECT screen_id FROM screen_images LIMIT 1')
  if (existing) return
  await db.exec(
    `INSERT INTO screen_images (screen_id, image_id, sort_order)
     SELECT s.id, i.id, i.sort_order
     FROM screens s
     JOIN menu_images i ON i.menu_id = s.menu_id`,
  )
}

async function remapLegacyScreenIds(db: Db): Promise<void> {
  const rows = await db.all<{ id: string; public_id: string }>('SELECT id, public_id FROM screens')
  const used = new Set(rows.map((row) => row.public_id).filter((id) => /^\d{4}$/.test(id)))
  for (const row of rows) {
    if (/^\d{4}$/.test(row.public_id)) continue
    let next = ''
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const candidate = randomDigits(4)
      if (used.has(candidate)) continue
      next = candidate
      break
    }
    if (!next) throw new Error('Could not allocate a 4-digit screen id')
    used.add(next)
    await db.run('UPDATE screens SET public_id = ?, updated_at = ? WHERE id = ?', [
      next,
      new Date().toISOString(),
      row.id,
    ])
  }
}

async function attachOrphanScreens(db: Db): Promise<void> {
  const businesses = await db.all<{ id: string }>('SELECT id FROM businesses')
  for (const business of businesses) {
    const loose = await db.get<{ id: string }>(
      'SELECT id FROM screens WHERE business_id = ? AND branch_id IS NULL',
      [business.id],
    )
    if (!loose) continue
    let branch = await db.get<{ id: string }>('SELECT id FROM branches WHERE business_id = ? ORDER BY created_at ASC LIMIT 1', [
      business.id,
    ])
    if (!branch) {
      const id = crypto.randomUUID()
      await db.run('INSERT INTO branches (id, business_id, name, address, created_at) VALUES (?, ?, ?, ?, ?)', [
        id,
        business.id,
        'Ana şube',
        '',
        new Date().toISOString(),
      ])
      branch = { id }
    }
    await db.run('UPDATE screens SET branch_id = ? WHERE business_id = ? AND branch_id IS NULL', [
      branch.id,
      business.id,
    ])
  }
}
