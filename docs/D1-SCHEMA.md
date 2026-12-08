# D1 schema — target model

## Status
This is the target schema, not the current deployed database. The current database has legacy tables and historical R2/session columns. Phase 1 must inspect the real schema before writing migrations.

Never edit a migration that may have been applied. Add new, forward-only migration files.

## users
- id TEXT PRIMARY KEY
- telegram_id TEXT NOT NULL UNIQUE
- username, display_name TEXT NULL
- language TEXT NOT NULL DEFAULT 'fa'
- status TEXT: pending/active/disabled/deleting/deleted
- inbox_limit_override INTEGER NULL
- max_inbox_ttl_override_seconds INTEGER NULL
- created_at, updated_at TEXT NOT NULL
- approved_at, disabled_at TEXT NULL

Store Telegram IDs as text. The one administrator is configured by Worker secret, not a mutable role field.

## domains
- id TEXT PRIMARY KEY
- name TEXT NOT NULL UNIQUE
- enabled INTEGER NOT NULL DEFAULT 1
- is_default INTEGER NOT NULL DEFAULT 0
- created_at, updated_at TEXT NOT NULL

Validate domain names and ensure only one default enabled domain.

## inboxes
- id TEXT PRIMARY KEY
- user_id TEXT NOT NULL REFERENCES users(id)
- domain_id TEXT NOT NULL REFERENCES domains(id)
- local_part TEXT NOT NULL
- address TEXT NOT NULL UNIQUE
- created_at, expires_at TEXT NOT NULL
- status TEXT: active/expired/disabled/deleting/deleted
- message_count INTEGER NOT NULL DEFAULT 0
- last_message_at TEXT NULL

Do not store reusable plaintext inbox tokens. Telegram identity is the ownership credential; check user ID, inbox owner and current status on every read.

## messages
- id TEXT PRIMARY KEY
- inbox_id TEXT NOT NULL REFERENCES inboxes(id)
- message_id_header TEXT NULL
- dedupe_fingerprint TEXT NOT NULL
- from_addr, to_addr TEXT NOT NULL
- subject, sent_at, text_body, html_body TEXT NULL
- otp_code, otp_kind, otp_source TEXT NULL
- size_bytes INTEGER NOT NULL
- created_at TEXT NOT NULL

Add unique indexes for (inbox_id, message_id_header) when non-null and (inbox_id, dedupe_fingerprint).

## attachments
- id TEXT PRIMARY KEY
- message_id TEXT NOT NULL REFERENCES messages(id)
- filename, content_type TEXT NOT NULL
- size_bytes INTEGER NOT NULL
- content_disposition, content_id TEXT NULL
- is_inline INTEGER NOT NULL DEFAULT 0
- blob BLOB NULL
- telegram_file_id TEXT NULL
- delivery_status TEXT: pending/uploading/sent/retry/failed/expired
- attempt_count INTEGER NOT NULL DEFAULT 0
- next_attempt_at, last_error_code TEXT NULL
- created_at, expires_at TEXT NOT NULL

After Telegram accepts upload, persist file_id, mark sent and set blob to NULL.

## notification_outbox
- id TEXT PRIMARY KEY
- user_id, inbox_id, message_id TEXT NOT NULL
- kind TEXT NOT NULL
- status TEXT: pending/processing/sent/retry/failed
- attempt_count INTEGER NOT NULL DEFAULT 0
- next_attempt_at, lease_owner, lease_until, last_error_code TEXT NULL
- created_at TEXT NOT NULL
- sent_at TEXT NULL

Use leases to prevent concurrent claims.

## processed_updates
update_id INTEGER PRIMARY KEY, processed_at TEXT NOT NULL, expires_at TEXT NOT NULL.

## interaction_states
id, telegram_id, chat_id, kind, state_json, expires_at, created_at. Keep state short-lived and non-secret; validate every transition.

## settings
key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NULL. Never store credentials here.

## dashboard_messages (optional)
telegram_id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, message_id INTEGER NOT NULL, updated_at TEXT NOT NULL. Add only if persistent dashboard editing materially helps.

## Required indexes
users(telegram_id,status); inboxes(user_id,status,expires_at); unique inboxes(address); messages(inbox_id,created_at DESC); unique message dedupe indexes; attachments(message_id) and (delivery_status,next_attempt_at,expires_at); outbox(status,next_attempt_at,lease_until); processed_updates(expires_at); interaction_states(telegram_id,expires_at).

## Migration policy
1. Inspect PRAGMA table_info, indexes, foreign keys and wrangler d1 migrations list.
2. Keep migration history immutable.
3. Prefer additive changes and retryable backfills.
4. Do not drop legacy columns until old paths are removed and production data is understood.
5. Test migrations locally.
6. Production migrations run automatically in GitHub Actions before Worker deployment.
7. Destructive/data-transforming migrations require owner approval and backup/rollback plan.

Historical sessions, R2 key columns and attachment placeholders may remain in production. Their presence does not authorize new R2 use.
