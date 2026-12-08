# Data retention and cleanup

## Principles
Temporary inboxes should leave as little data behind as practical. Access revocation is immediate; physical deletion is bounded, retryable and idempotent.

## Initial proposed defaults
| Data | Proposed retention |
|---|---|
| Inbox | User-selected lifetime within admin limits; default 1 hour |
| Messages | Until owning inbox expires or is deleted |
| Pending attachment BLOB | Up to 24 hours |
| Delivered attachment bytes | Deleted immediately after successful Telegram upload |
| Telegram file_id | Until owning message/inbox is deleted |
| Outbox | Keep only as long as needed for retry/diagnostics |
| Processed update IDs | Short deduplication window tuned to Telegram retry behavior |
| Interaction state | Short TTL, normally minutes |
| Logs | Minimal metadata; no email bodies or secrets |

Values are proposals and must be validated before release.

## Inbox lifecycle
Active inbox is accessible only to its active owner. Expired inboxes are inaccessible immediately based on expires_at, even before cleanup. Disabled and deleting inboxes are inaccessible. Deleted inboxes have no remaining message or attachment data.

## User lifecycle
Disabling a user immediately prevents new inbox creation, inbox reads, message reads and notification delivery. Cleanup may be asynchronous, bounded and idempotent.

## Attachment lifecycle
1. Parse within configured limits.
2. Persist temporary BLOB with short expiry.
3. Attempt Telegram upload.
4. On success, persist telegram_file_id, mark sent and set BLOB to NULL.
5. On transient failure, schedule bounded retry.
6. On permanent failure, retry exhaustion or TTL expiry, remove raw bytes and retain only safe status/metadata if useful.
7. Manual resend uses telegram_file_id when available.

Delivered raw bytes must not be retained indefinitely.

## Outbox lifecycle
Statuses: pending, processing, sent, retry, failed. Claims use leases. Use bounded exponential backoff with jitter and respect Telegram retry_after. Never retry permanent errors indefinitely.

## Cleanup requirements
- Bounded batches; no unbounded scans.
- Idempotent operations and safe partial-failure handling.
- Indexes for expiry and retry selection.
- Metrics for oldest pending job, retry count and cleanup lag.
- Never delete another active user's data.
- Tests for inboxes, messages, BLOBs, outbox and interaction state.

## Exactly-once limitation
Telegram API calls and D1 writes cannot share an atomic transaction. A Worker can crash after Telegram accepts a message but before D1 records success. A retry may send a duplicate. The guarantee is at-least-once with deduplication where possible, not exactly-once.
