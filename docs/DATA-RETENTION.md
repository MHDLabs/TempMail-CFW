# Data retention and cleanup

## Principles
Temporary inboxes should leave as little data behind as practical. Access revocation is immediate; physical deletion is bounded, retryable and idempotent.

## Implemented retention
| Data | Retention |
|---|---|
| Inbox | User-selected lifetime within admin limits; default 24 hours |
| Messages | Until owning inbox expires or is deleted |
| Pending attachment BLOB | Up to 24 hours (`attachmentRetentionSeconds` setting) |
| Delivered attachment bytes | Deleted immediately after successful Telegram upload (BLOB set to NULL) |
| Telegram file_id | Until owning message/inbox is deleted |
| Outbox rows | Done/failed rows older than 7 days are pruned |
| Processed update IDs | 7 days |
| Callbacks | Until expiry (24 h; confirmations 15 min), then pruned |
| Interaction state (ui_state) | Flow TTL 30 minutes of inactivity |
| Rate-limit rows | 1-hour windows, pruned after the window |
| Logs | Minimal metadata; no email bodies or secrets |

## Inbox lifecycle
Active inbox is accessible only to its active owner. Expired inboxes are inaccessible immediately based on `expires_at`, even before cleanup. Disabling an Inbox stops new inbound mail and attachment delivery, but its owner can still inspect its existing history until expiry or deletion. Deleted inboxes have no remaining message or attachment data (purge removes messages, attachments and outbox rows for the inbox).

## User lifecycle
Disabling a user immediately prevents new inbox creation, inbox reads, message reads and notification delivery (checked on every read path and in delivery). Deleting a user removes all owned Inbox and dependent data in a D1 batch. Cleanup of their inboxes is asynchronous, bounded and idempotent.

## Attachment lifecycle
1. Parse within configured limits.
2. Persist temporary BLOB with short expiry.
3. Attempt Telegram upload (notification first).
4. On success, persist telegram_file_id, mark delivered and set BLOB to NULL.
5. On transient failure, schedule bounded retry (5 attempts).
6. On permanent failure, retry exhaustion or TTL expiry, remove raw bytes and retain only safe status/metadata.
7. Manual resend uses telegram_file_id when available; otherwise the row fails with "bytes unavailable" rather than inventing content.

Delivered raw bytes must not be retained indefinitely.

## Outbox lifecycle
Statuses: pending, processing, done, failed. Claims use leases (120 s cron lease). Bounded exponential backoff with jitter; Telegram `retry_after` honoured. Permanent errors fail fast. Never retry permanent errors indefinitely.

## Cleanup requirements (implemented in `runCleanup`, cron every 5 min)
- Bounded batches (25 inboxes/batch; 500 callbacks/updates; 200 outbox rows); no unbounded scans.
- Idempotent operations and safe partial-failure handling (per-step try/catch, stats returned).
- Indexes for expiry and retry selection.
- Never delete another active user's data (purges are scoped by inbox id / disabled-owner join).
- Tests for inboxes, messages, BLOBs, outbox and interaction state (`tests/cleanup.test.ts`).

## Exactly-once limitation
Telegram API calls and D1 writes cannot share an atomic transaction. A Worker can crash after Telegram accepts a message but before D1 records success. A retry may send a duplicate. The guarantee is at-least-once with deduplication where possible, not exactly-once.
