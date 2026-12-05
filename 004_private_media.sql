-- Private media access: old records remain in place; new uploads store a random key.
ALTER TABLE mf_uploads ADD COLUMN IF NOT EXISTS storage_key TEXT;
CREATE INDEX IF NOT EXISTS mf_uploads_owner_idx ON mf_uploads(owner_id, created_at DESC);
