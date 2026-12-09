# D1 schema — implemented model (migrations 0001–0005)

## Status
Implemented by `migrations/0003_telegram.sql` and `migrations/0004_inbox_display_name.sql` (additive, backward-compatible; historical migration files remain unchanged). Verified by `tests/migration.test.ts` against a disposable in-memory database and applied to production D1 by GitHub Actions run [#22](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48145936196). Production already contained every column introduced by 0002, although Wrangler's migration ledger did not record that migration; the workflow verified those columns and reconciled the ledger before applying 0003. The schema below is the production schema expected by the current Worker.

Never edit a migration that may have been applied. Add new, forward-only migration files.

## users (0003)
- `telegram_id` INTEGER PRIMARY KEY (Telegram user ID — canonical identity)
- `username`, `first_name` TEXT NULL
- `language` TEXT NOT NULL DEFAULT 'fa' (`fa` | `en`)
- `status` TEXT NOT NULL DEFAULT 'pending' (`pending` | `approved` | `disabled`; validated in code)
- `is_admin` INTEGER NOT NULL DEFAULT 0 (mirror of the `TELEGRAM_ADMIN_ID` secret; the secret is authoritative)
- `created_at`, `updated_at` TEXT NOT NULL; `last_seen_at` TEXT NULL; `note` TEXT NULL

## user_limits (0003)
- `telegram_id` INTEGER PRIMARY KEY REFERENCES users (ON DELETE CASCADE)
- `max_active_inboxes`, `max_lifetime_seconds` INTEGER NULL (NULL = use global setting)
- `updated_at` TEXT NOT NULL

## settings (0003)
- `key` TEXT PRIMARY KEY (see `SETTING_KEYS` in `src/types/env.ts`)
- `value` TEXT NOT NULL (decimal integer, parsed by `loadSettings`)
- `updated_at` TEXT NOT NULL
- Never store credentials here. Env vars seed values; D1 rows win.

## domains (0001 + 0003)
- `id` TEXT PRIMARY KEY, `name` TEXT NOT NULL UNIQUE, `created_at` TEXT NOT NULL
- 0003: `is_active` INTEGER NOT NULL DEFAULT 1, `updated_at` TEXT NULL
- First run: when the table is empty, the env seed (`EMAIL_DOMAINS`) is the domain list; rows are materialized lazily when an inbox is created for a seed domain. DB rows win once present.

## inboxes (0001 + 0003)
- `id` TEXT PRIMARY KEY, `domain_id` TEXT NOT NULL REFERENCES domains, `local_part` TEXT NOT NULL
- `address` TEXT NOT NULL UNIQUE, `token_hash` TEXT NOT NULL (legacy column; value `'none'` for Telegram inboxes — Telegram identity is the credential)
- `created_at`, `expires_at` TEXT NOT NULL; `message_count` INTEGER NOT NULL DEFAULT 0
- 0003: `user_id` INTEGER NULL (NULL = legacy row, never served to any Telegram user), `status` TEXT NOT NULL DEFAULT 'active' (`active` | `disabled`)
- 0004: `display_name` TEXT NULL (user-defined label shown in Telegram; does not affect the email address)
- UNIQUE (`domain_id`, `local_part`); indexes: `idx_inboxes_expires_at`, `idx_inboxes_user (user_id, expires_at)`, `idx_inboxes_user_status (user_id, status, expires_at)`

## messages (0001 + 0002 + 0003)
- `id` TEXT PRIMARY KEY, `inbox_id` TEXT NOT NULL REFERENCES inboxes (ON DELETE CASCADE)
- `message_id_header` TEXT NULL, `from_addr`, `to_addr`, `subject`, `date`, `text_body` TEXT NULL
- 0001 legacy columns (unused by the Telegram implementation, retained): `html_r2_key`, `raw_r2_key`
- 0002: `html_body`, `otp_code`, `otp_kind`, `otp_source` TEXT NULL
- 0003: `dedup_hash` TEXT NULL, `skipped_attachments` INTEGER NOT NULL DEFAULT 0
- `size_bytes` INTEGER NULL, `created_at` TEXT NOT NULL
- Indexes: `idx_messages_inbox_created (inbox_id, created_at)`; partial unique `idx_messages_dedup (inbox_id, message_id_header) WHERE message_id_header IS NOT NULL`; partial unique `idx_messages_dedup_hash (inbox_id, dedup_hash) WHERE dedup_hash IS NOT NULL`

## attachments (0001 + 0002 + 0003)
- `id` TEXT PRIMARY KEY, `message_id` TEXT NOT NULL REFERENCES messages (ON DELETE CASCADE)
- `filename`, `content_type` TEXT NULL; `size_bytes` INTEGER NOT NULL
- `r2_key` TEXT NOT NULL UNIQUE (legacy column; new rows use the placeholder `meta:<id>` — not an object-store path)
- 0002: `content_disposition`, `content_id` TEXT NULL; `is_inline` INTEGER NOT NULL DEFAULT 0
- 0003: `data` BLOB NULL (temporary bytes, cleared after delivery), `telegram_file_id` TEXT NULL, `status` TEXT NOT NULL DEFAULT 'pending' (`pending` | `delivered` | `failed` | `skipped` | `expired`), `suspicious` INTEGER NOT NULL DEFAULT 0, `warning` TEXT NULL, `attempts` INTEGER NOT NULL DEFAULT 0, `error` TEXT NULL
- Indexes: `idx_attachments_message (message_id)`, `idx_attachments_pending (status, created_at)`, partial `idx_attachments_file (telegram_file_id) WHERE telegram_file_id IS NOT NULL`

## notification_outbox (0003 + 0005)
- `id` TEXT PRIMARY KEY, `kind` TEXT NOT NULL (`notify` | `attachment`)
- `inbox_id`, `message_id`, `attachment_id` TEXT NULL; `chat_id` INTEGER NOT NULL
- `payload` TEXT NOT NULL DEFAULT '{}', `status` TEXT NOT NULL DEFAULT 'pending' (`pending` | `processing` | `done` | `failed`)
- `attempts` INTEGER NOT NULL DEFAULT 0, `next_attempt_at` TEXT NOT NULL, `leased_until` TEXT NULL, `lease_token` TEXT NULL (0005), `error` TEXT NULL
- `created_at`, `updated_at` TEXT NOT NULL
- Indexes: `idx_outbox_due (status, next_attempt_at)`, `idx_outbox_message (message_id, status)`, `idx_outbox_attachment (attachment_id, status)`
- Claims are atomic conditional UPDATEs (`tryClaimRow`) with random lease tokens (0005). Completion, retry and failure updates require the same token, preventing an expired worker from overwriting a newer claimant.

## processed_updates (0003)
- `update_id` INTEGER PRIMARY KEY, `received_at` TEXT NOT NULL
- Insert-or-ignore semantics (`claimUpdate`); rows older than 7 days are pruned by cleanup.

## ui_state (0003)
- `telegram_id` INTEGER PRIMARY KEY, `flow` TEXT NOT NULL, `step` TEXT NOT NULL, `data` TEXT NOT NULL DEFAULT '{}' (validated JSON, no secrets)
- `message_id` INTEGER NULL, `message_kind` TEXT NULL (dashboard reference), `updated_at` TEXT NOT NULL
- Flows expire after 30 minutes of inactivity.

## callbacks (0003)
- `id` TEXT PRIMARY KEY (16 chars, `cb_` prefix added at the API layer), `owner_id` INTEGER NOT NULL, `kind` TEXT NOT NULL, `payload` TEXT NOT NULL (JSON), `created_at`, `expires_at` TEXT NOT NULL
- Index: `idx_callbacks_owner (owner_id, expires_at)`

## rate_limits (0003)
- `user_key` TEXT, `action` TEXT, `window_start` INTEGER, `count` INTEGER NOT NULL DEFAULT 1; PRIMARY KEY (`user_key`, `action`, `window_start`)
- Fixed windows in D1; no KV.

## audit_log (0003)
- `id` TEXT PRIMARY KEY, `actor_id` INTEGER NOT NULL, `action` TEXT NOT NULL, `target` TEXT NULL, `detail` TEXT NULL, `created_at` TEXT NOT NULL
- Index: `idx_audit_log_actor (actor_id, created_at)`

## sessions (0001, legacy)
- Retained for backward compatibility; no new rows are written. Cleanup deletes expired leftovers.

## Migration policy
1. Inspect `PRAGMA table_info`, indexes, foreign keys and `wrangler d1 migrations list` before changing schema.
2. Keep migration history immutable; never edit 0001/0002/0003/0004.
3. Prefer additive changes and retryable backfills.
4. Test migrations on a disposable database first (`tests/migration.test.ts`).
5. Production migrations run automatically in GitHub Actions before Worker deployment. For this existing database, the workflow first verifies the complete 0002 column set and records 0002 as satisfied only when every expected column is already present; it never edits or replays the historical migration.
6. Destructive/data-transforming migrations require owner approval and a backup/rollback plan.
7. Legacy columns (`html_r2_key`, `raw_r2_key`, `r2_key`, `token_hash`, `sessions`) are retained for compatibility; their presence does not authorize new R2/session use.
