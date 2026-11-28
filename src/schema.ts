/** Keep in sync with migrations/0001_init.sql. A test fails if the two diverge. */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  business_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id)
);

CREATE TABLE IF NOT EXISTS menus (
  id TEXT PRIMARY KEY,
  business_id TEXT,
  name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'TEMPLATE',
  slideshow_interval_sec INTEGER NOT NULL DEFAULT 10,
  title TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'TRY',
  accent_color TEXT NOT NULL DEFAULT '#c4522a',
  background_color TEXT NOT NULL DEFAULT '#141210',
  text_color TEXT NOT NULL DEFAULT '#f4efe6',
  show_qr INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id)
);

CREATE TABLE IF NOT EXISTS screens (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  device_token_hash TEXT NOT NULL UNIQUE,
  business_id TEXT,
  name TEXT NOT NULL,
  menu_id TEXT,
  orientation TEXT NOT NULL DEFAULT 'landscape',
  last_seen_at TEXT,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id),
  FOREIGN KEY (menu_id) REFERENCES menus(id)
);

CREATE TABLE IF NOT EXISTS menu_images (
  id TEXT PRIMARY KEY,
  menu_id TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (menu_id) REFERENCES menus(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  menu_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (menu_id) REFERENCES menus(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_screens_business ON screens(business_id);
CREATE INDEX IF NOT EXISTS idx_screens_menu ON screens(menu_id);
CREATE INDEX IF NOT EXISTS idx_menus_business ON menus(business_id);
CREATE INDEX IF NOT EXISTS idx_images_menu ON menu_images(menu_id);
CREATE INDEX IF NOT EXISTS idx_items_menu ON menu_items(menu_id);
CREATE INDEX IF NOT EXISTS idx_users_business ON users(business_id);
`
