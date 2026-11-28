import { hashPassword } from './crypto.js'
import type { Deps } from './deps.js'

const DEMO_ITEMS: Array<[string, string, string, number]> = [
  ['Kahveler', 'Espresso', 'Tek shot', 7000],
  ['Kahveler', 'Americano', '', 8500],
  ['Kahveler', 'Latte', '', 9500],
  ['Kahveler', 'Filtre kahve', 'Günün çekirdeği', 8000],
  ['Çaylar', 'Çay', '', 2500],
  ['Çaylar', 'Adaçayı', '', 6000],
  ['Çaylar', 'Ihlamur', '', 6000],
  ['Fırın', 'Simit', '', 3000],
  ['Fırın', 'Poğaça', 'Peynirli', 4500],
  ['Fırın', 'Sandviç', 'Hindi & kaşar', 11000],
  ['Tatlılar', 'Cheesecake', '', 14000],
  ['Tatlılar', 'Brownie', '', 12000],
]

export async function seed(deps: Deps): Promise<void> {
  const { db, config } = deps
  if (config.superAdminPassword) {
    const existing = await db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [
      config.superAdminEmail.toLowerCase(),
    ])
    if (!existing) {
      const now = new Date().toISOString()
      await db.run(
        'INSERT INTO users (id, email, password_hash, name, role, business_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          crypto.randomUUID(),
          config.superAdminEmail.toLowerCase(),
          await hashPassword(config.superAdminPassword, config.jwtSecret),
          config.superAdminName,
          'SUPER_ADMIN',
          null,
          now,
        ],
      )
    }
  } else {
    console.log(JSON.stringify({ level: 'warn', msg: 'SUPER_ADMIN_PASSWORD unset; super admin was not created' }))
  }

  if (!config.seedDemo) return
  const demo = await db.get<{ id: string }>("SELECT id FROM businesses WHERE slug = 'demo-kafe'")
  if (demo) return
  const now = new Date().toISOString()
  const businessId = crypto.randomUUID()
  const menuId = crypto.randomUUID()
  await db.run('INSERT INTO businesses (id, name, slug, active, created_at) VALUES (?, ?, ?, 1, ?)', [
    businessId,
    'Demo Kafe',
    'demo-kafe',
    now,
  ])
  await db.run(
    'INSERT INTO users (id, email, password_hash, name, role, business_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      crypto.randomUUID(),
      'demo@vitrin.local',
      await hashPassword('demokafe1', config.jwtSecret),
      'Demo',
      'OWNER',
      businessId,
      now,
    ],
  )
  await db.run(
    `INSERT INTO menus (
      id, business_id, name, mode, slideshow_interval_sec, title, currency,
      accent_color, background_color, text_color, show_qr, updated_at, created_at
    ) VALUES (?, ?, ?, 'TEMPLATE', 10, ?, 'TRY', '#e07a4c', '#141210', '#f4efe6', 1, ?, ?)`,
    [menuId, businessId, 'Ana Menü', 'Demo Kafe', now, now],
  )
  let order = 0
  for (const [category, name, description, price] of DEMO_ITEMS) {
    await db.run(
      `INSERT INTO menu_items (id, menu_id, category, name, description, price_cents, sort_order, available)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [crypto.randomUUID(), menuId, category, name, description, price, order],
    )
    order += 1
  }
}
