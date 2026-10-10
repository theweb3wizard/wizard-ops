-- Phase 2: add moderator role to memberships.
-- Apply after 0002_task_lifecycle.sql.
ALTER TABLE tenant_memberships DROP CONSTRAINT IF EXISTS tenant_memberships_role_check;
ALTER TABLE tenant_memberships
  ADD CONSTRAINT tenant_memberships_role_check
  CHECK (role IN ('owner','admin','operator','moderator','viewer'));
