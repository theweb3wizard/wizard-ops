-- Phase 5: full-text search support for approved playbook lookup.
-- Apply after 0003_roles_moderator.sql.
ALTER TABLE playbook_entries
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(content,''))) STORED;

CREATE INDEX IF NOT EXISTS playbook_entries_search_idx ON playbook_entries USING GIN (search_tsv);
CREATE INDEX IF NOT EXISTS playbook_entries_tenant_version_idx ON playbook_entries(tenant_id, version DESC);
