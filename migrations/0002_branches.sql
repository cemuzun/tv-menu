-- Applied automatically on startup as well. Safe to re-run only the CREATE
-- statements; the ALTER lines fail once the column exists and the app ignores that.
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id)
);

CREATE TABLE IF NOT EXISTS login_guards (
  scope TEXT NOT NULL,
  subject TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (scope, subject)
);

ALTER TABLE screens ADD COLUMN branch_id TEXT;
ALTER TABLE screens ADD COLUMN slideshow_interval_sec INTEGER NOT NULL DEFAULT 10;
ALTER TABLE screens ADD COLUMN connected INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN branch_id TEXT;
CREATE INDEX IF NOT EXISTS idx_branches_business ON branches(business_id);
CREATE INDEX IF NOT EXISTS idx_screens_branch ON screens(branch_id);
