-- 0003: Telegram-first schema (additive, backward-compatible).
-- Never edit 0001/0002. Existing rows keep working: legacy inboxes have
-- NULL user_id and are inaccessible to Telegram users (no owner); legacy
-- attachment rows keep their meta:<id> r2_key placeholder and NULL data.
-- CHECK constraints are used only on newly created tables: SQLite forbids
-- several constraint forms on ALTER TABLE ADD COLUMN, so columns added to
-- existing tables carry plain types and are validated in application code.

CREATE TABLE IF NOT EXISTS users (
  telegram_id INTEGER PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  language TEXT NOT NULL DEFAULT 'fa',
  status TEXT NOT NULL DEFAULT 'pending',
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_seen_at TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS user_limits (
  telegram_id INTEGER PRIMARY KEY,
  max_active_inboxes INTEGER,
  max_lifetime_seconds INTEGER,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (telegram_id) REFERENCES users(telegram_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  inbox_id TEXT,
  message_id TEXT,
  attachment_id TEXT,
  chat_id INTEGER NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  leased_until TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_outbox_due ON notification_outbox(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_outbox_message ON notification_outbox(message_id, status);
CREATE INDEX IF NOT EXISTS idx_outbox_attachment ON notification_outbox(attachment_id, status);

CREATE TABLE IF NOT EXISTS processed_updates (
  update_id INTEGER PRIMARY KEY,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ui_state (
  telegram_id INTEGER PRIMARY KEY,
  flow TEXT NOT NULL,
  step TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  message_id INTEGER,
  message_kind TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS callbacks (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_callbacks_owner ON callbacks(owner_id, expires_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  user_key TEXT NOT NULL,
  action TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_key, action, window_start)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log(actor_id, created_at);

-- Domains: activation flag (application code treats missing/NULL as active
-- for pre-migration rows only when the row was created before this column).
ALTER TABLE domains ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE domains ADD COLUMN updated_at TEXT;

-- Inboxes: Telegram ownership and enable/disable. Legacy rows (user_id NULL)
-- are never served to any Telegram user.
ALTER TABLE inboxes ADD COLUMN user_id INTEGER;
ALTER TABLE inboxes ADD COLUMN status TEXT NOT NULL DEFAULT 'active';

CREATE INDEX IF NOT EXISTS idx_inboxes_user ON inboxes(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_inboxes_user_status ON inboxes(user_id, status, expires_at);

-- Messages: fallback deduplication hash for messages without a Message-ID.
ALTER TABLE messages ADD COLUMN dedup_hash TEXT;
ALTER TABLE messages ADD COLUMN skipped_attachments INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_dedup_hash
  ON messages(inbox_id, dedup_hash)
  WHERE dedup_hash IS NOT NULL;

-- Attachments: temporary D1 BLOB lifecycle + Telegram delivery state.
-- D1 caps a single row/BLOB at 2,000,000 bytes; the application caps each
-- attachment well below that (default 512 KiB) before it reaches this table.
ALTER TABLE attachments ADD COLUMN data BLOB;
ALTER TABLE attachments ADD COLUMN telegram_file_id TEXT;
ALTER TABLE attachments ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE attachments ADD COLUMN suspicious INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attachments ADD COLUMN warning TEXT;
ALTER TABLE attachments ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attachments ADD COLUMN error TEXT;

CREATE INDEX IF NOT EXISTS idx_attachments_pending
  ON attachments(status, created_at);
CREATE INDEX IF NOT EXISTS idx_attachments_file
  ON attachments(telegram_file_id) WHERE telegram_file_id IS NOT NULL;
