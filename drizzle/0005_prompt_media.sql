CREATE TABLE IF NOT EXISTS prompt_media_config (
  id INTEGER PRIMARY KEY CHECK(id=1),
  encrypted TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prompt_media (
  id TEXT PRIMARY KEY,
  format TEXT NOT NULL CHECK(format IN ('jpg','png','webp','gif','avif')),
  actor TEXT NOT NULL,
  uploaded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS prompt_media_rate ON prompt_media(actor,uploaded_at);
