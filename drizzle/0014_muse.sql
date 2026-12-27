CREATE TABLE IF NOT EXISTS muse_keys (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  label TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);
--> statement-breakpoint
ALTER TABLE lore_ideas ADD COLUMN edit_rev INTEGER NOT NULL DEFAULT 1;
