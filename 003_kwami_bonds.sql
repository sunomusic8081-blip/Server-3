CREATE TABLE IF NOT EXISTS mf_kwami_bonds (
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  kwami_name VARCHAR(32) NOT NULL,
  affinity INTEGER NOT NULL DEFAULT 0 CHECK (affinity BETWEEN 0 AND 1000),
  interaction_count INTEGER NOT NULL DEFAULT 0,
  last_interaction_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(user_id,kwami_name)
);
