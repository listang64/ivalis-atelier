CREATE TABLE task_validations (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX task_validations_task_seq ON task_validations(task_id,seq);
ALTER TABLE task_recap_seen ADD COLUMN through_validation_seq INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_recap_seen ADD COLUMN through_patch_version INTEGER NOT NULL DEFAULT 609;
