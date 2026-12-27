CREATE TABLE IF NOT EXISTS question_groups (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  questions TEXT NOT NULL,
  answers TEXT NOT NULL,
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS question_groups_owner ON question_groups(owner_id,created_at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS question_groups_pending ON question_groups(owner_id,title,questions) WHERE completed_at IS NULL;
