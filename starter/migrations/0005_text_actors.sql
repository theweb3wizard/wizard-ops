-- Phase 9 (live Neon): actor columns hold app-level string IDs, not users.uuid.
-- Apply after 0004_fts_playbook.sql.
ALTER TABLE approvals DROP CONSTRAINT IF EXISTS approvals_approved_by_fkey;
ALTER TABLE approvals ALTER COLUMN approved_by TYPE text USING approved_by::text;
ALTER TABLE playbook_changes DROP CONSTRAINT IF EXISTS playbook_changes_approved_by_fkey;
ALTER TABLE playbook_changes ALTER COLUMN approved_by TYPE text USING approved_by::text;
ALTER TABLE playbook_entries DROP CONSTRAINT IF EXISTS playbook_entries_created_by_fkey;
ALTER TABLE playbook_entries ALTER COLUMN created_by TYPE text USING created_by::text;
