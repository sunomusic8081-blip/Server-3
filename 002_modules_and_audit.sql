CREATE TABLE IF NOT EXISTS mf_module_members (
  record_id UUID NOT NULL REFERENCES mf_module_records(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  member_role VARCHAR(16) NOT NULL DEFAULT 'member' CHECK (member_role IN ('owner','admin','member','actor')),
  membership_status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (membership_status IN ('pending','active','rejected')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(record_id,user_id)
);
CREATE INDEX IF NOT EXISTS mf_module_members_user_idx ON mf_module_members(user_id,membership_status);

CREATE TABLE IF NOT EXISTS mf_admin_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES mf_users(id),
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(32),
  target_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_admin_audit_created_idx ON mf_admin_audit(created_at DESC);
