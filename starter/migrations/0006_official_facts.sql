-- Preserve existing playbook rows; official facts are immutable revisions.
ALTER TABLE playbook_entries ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general';
ALTER TABLE playbook_entries ADD COLUMN IF NOT EXISTS official_fact jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS playbook_official_topic_revision
  ON playbook_entries (tenant_id, (official_fact->>'topic'), (official_fact->>'revision'))
  WHERE official_fact IS NOT NULL;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS assurance_paused boolean NOT NULL DEFAULT true;
