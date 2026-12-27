CREATE TABLE IF NOT EXISTS task_sheets (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  title TEXT NOT NULL,
  row_count INTEGER NOT NULL,
  col_count INTEGER NOT NULL,
  cells TEXT NOT NULL DEFAULT '{}',
  headings TEXT NOT NULL DEFAULT '[]',
  rev INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS task_sheets_task ON task_sheets(task_id,deleted_at,updated_at);
