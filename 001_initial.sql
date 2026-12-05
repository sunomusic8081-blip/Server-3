CREATE TABLE IF NOT EXISTS mf_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mf_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  miracode VARCHAR(24) NOT NULL UNIQUE,
  display_name VARCHAR(80) NOT NULL,
  bio VARCHAR(500) NOT NULL DEFAULT '',
  avatar_url TEXT,
  cover_url TEXT,
  privacy VARCHAR(12) NOT NULL DEFAULT 'public' CHECK (privacy IN ('public','private')),
  role VARCHAR(16) NOT NULL DEFAULT 'user' CHECK (role IN ('user','moderator','admin')),
  selected_miraculous VARCHAR(40),
  selected_kwami VARCHAR(40),
  theme_mode VARCHAR(8) NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark','light','system')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_users_username_idx ON mf_users (LOWER(username));
CREATE INDEX IF NOT EXISTS mf_users_miracode_idx ON mf_users (miracode);

CREATE TABLE IF NOT EXISTS mf_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  jti TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_sessions_user_idx ON mf_sessions(user_id);

CREATE TABLE IF NOT EXISTS mf_password_resets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mf_friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (requester_id <> addressee_id),
  UNIQUE (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS mf_friendships_addressee_idx ON mf_friendships(addressee_id,status);

CREATE TABLE IF NOT EXISTS mf_blocks (
  blocker_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(blocker_id,blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS mf_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  target_type VARCHAR(24) NOT NULL,
  target_id UUID NOT NULL,
  reason VARCHAR(80) NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  reviewed_by UUID REFERENCES mf_users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mf_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  media_type VARCHAR(16),
  visibility VARCHAR(12) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','friends','private')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (length(body) <= 5000)
);
CREATE INDEX IF NOT EXISTS mf_posts_feed_idx ON mf_posts(created_at DESC);
CREATE INDEX IF NOT EXISTS mf_posts_author_idx ON mf_posts(author_id,created_at DESC);

CREATE TABLE IF NOT EXISTS mf_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES mf_posts(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES mf_comments(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_comments_post_idx ON mf_comments(post_id,created_at);

CREATE TABLE IF NOT EXISTS mf_post_reactions (
  post_id UUID NOT NULL REFERENCES mf_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  reaction VARCHAR(20) NOT NULL DEFAULT 'like',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(post_id,user_id)
);

CREATE TABLE IF NOT EXISTS mf_mentions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  target_user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  content_type VARCHAR(16) NOT NULL,
  content_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(actor_id,target_user_id,content_type,content_id)
);

CREATE TABLE IF NOT EXISTS mf_stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  media_url TEXT NOT NULL,
  media_type VARCHAR(16) NOT NULL DEFAULT 'image',
  caption VARCHAR(500) NOT NULL DEFAULT '',
  visibility VARCHAR(12) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','friends','private')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_stories_active_idx ON mf_stories(expires_at DESC);

CREATE TABLE IF NOT EXISTS mf_story_views (
  story_id UUID NOT NULL REFERENCES mf_stories(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(story_id,viewer_id)
);
CREATE TABLE IF NOT EXISTS mf_story_reactions (
  story_id UUID NOT NULL REFERENCES mf_stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  reaction VARCHAR(20) NOT NULL DEFAULT 'like',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(story_id,user_id)
);

CREATE TABLE IF NOT EXISTS mf_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind VARCHAR(12) NOT NULL DEFAULT 'direct' CHECK (kind IN ('direct','group')),
  title VARCHAR(100),
  created_by UUID NOT NULL REFERENCES mf_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS mf_conversation_members (
  conversation_id UUID NOT NULL REFERENCES mf_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  member_role VARCHAR(16) NOT NULL DEFAULT 'member' CHECK (member_role IN ('member','admin')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_read_at TIMESTAMPTZ,
  PRIMARY KEY(conversation_id,user_id)
);
CREATE TABLE IF NOT EXISTS mf_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES mf_conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  media_type VARCHAR(16),
  message_type VARCHAR(16) NOT NULL DEFAULT 'text',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  CHECK (length(body) <= 5000)
);
CREATE INDEX IF NOT EXISTS mf_messages_conversation_idx ON mf_messages(conversation_id,created_at DESC);

CREATE TABLE IF NOT EXISTS mf_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES mf_users(id) ON DELETE SET NULL,
  kind VARCHAR(32) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(500) NOT NULL DEFAULT '',
  target_type VARCHAR(24),
  target_id UUID,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_notifications_user_idx ON mf_notifications(user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS mf_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES mf_conversations(id) ON DELETE CASCADE,
  caller_id UUID NOT NULL REFERENCES mf_users(id),
  callee_id UUID NOT NULL REFERENCES mf_users(id),
  media_mode VARCHAR(8) NOT NULL CHECK (media_mode IN ('audio','video')),
  status VARCHAR(16) NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing','accepted','rejected','ended','missed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS mf_module_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module VARCHAR(32) NOT NULL,
  owner_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility VARCHAR(12) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private','unlisted')),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_module_records_lookup_idx ON mf_module_records(module,created_at DESC);
CREATE INDEX IF NOT EXISTS mf_module_records_owner_idx ON mf_module_records(owner_id,module);

CREATE TABLE IF NOT EXISTS mf_ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  assistant_type VARCHAR(16) NOT NULL CHECK (assistant_type IN ('kwami','mirax')),
  kwami_name VARCHAR(32),
  title VARCHAR(120) NOT NULL DEFAULT 'Nova conversa',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS mf_ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES mf_ai_conversations(id) ON DELETE CASCADE,
  role VARCHAR(12) NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL CHECK (length(content) <= 12000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mf_game_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  game_key VARCHAR(32) NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mf_game_scores_leaderboard_idx ON mf_game_scores(game_key,score DESC,created_at);

CREATE TABLE IF NOT EXISTS mf_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES mf_users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  storage_key TEXT,
  mime_type VARCHAR(100) NOT NULL,
  byte_size BIGINT NOT NULL,
  url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
