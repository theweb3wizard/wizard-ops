-- Phase 1 production columns for the task lifecycle state machine.
-- Apply after 0001_initial_schema.sql.
ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS lease_owner text,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS tasks_state_next_attempt_idx ON tasks(state, next_attempt_at);
CREATE INDEX IF NOT EXISTS telegram_updates_bot_update_idx ON telegram_updates(bot_id, update_id);
