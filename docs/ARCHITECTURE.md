# Architecture — Telegram-first TempMail-CFW

## Status
Implemented in source on `main` (v0.2.0, 2026-12-08). Production deployment is not yet verified; see docs/ROADMAP.md.

## Runtime topology
External sender → Cloudflare Email Routing → Cloudflare Worker `email()` → D1 → (outbox) → Telegram Bot API.

Telegram webhook → Worker `POST /telegram` → user dashboard OR separate administrator dashboard.

Cron Trigger (every 5 minutes) → bounded outbox retry + expiry cleanup.

No separate web frontend, public API service, R2 bucket, outbound SMTP or external queue is part of the design. The only bindings are D1 (`DB`) and env seed vars.

## Module layout (implemented)
- `src/index.ts` — fetch/email/scheduled entry points; the only HTTP surface (`POST /telegram`, `GET /health`).
- `src/config.ts` — settings precedence (D1 > env seed > defaults), admin parsing, Telegram config validation.
- `src/types/env.ts` — `Env`, `Settings`, row types, setting keys/defaults.
- `src/i18n/` — fa/en dictionaries, RTL/date/duration formatting (Asia/Tehran).
- `src/email/` — bounded MIME parsing (`postal-mime` 4.2.1), HTML sanitization + text conversion, attachment content validation.
- `src/repositories/` — parameterized D1 access: users, domains, inboxes, messages, outbox, state (dedupe/ui/callbacks/rate limits).
- `src/services/` — inbox lifecycle, email ingestion, durable delivery (outbox), cleanup, D1 rate limiting, OTP extraction.
- `src/telegram/` — typed Bot API transport (`api.ts`), Rich Message renderer (`rich.ts`), presenter with fallback (`presenter.ts`), callback registry (`callbacks.ts`), screens (`screens.ts`), update/command/callback handler (`handler.ts`).
- `src/utils/` — validation, errors, logging, request IDs.
- `src/security/tokens.ts` — CSPRNG helpers.
- `migrations/` — 0001 (base), 0002 (D1 content columns), 0003 (Telegram model). Forward-only, never edited.
- `tests/` — FakeDb SQL double, fake Telegram API, seed helpers, 148 tests including a disposable-DB migration test.

Telegram handlers call domain services. Email ingestion never depends on Telegram update state.

## Inbound email flow
1. Email Routing invokes Worker email handler (one envelope recipient per invocation).
2. Validate size, recipient syntax, domain (active, configured), inbox (exists, active, unexpired), owner (approved).
3. Read raw bytes bounded by `maxMessageSizeBytes`; parse MIME with postal-mime under attachment quotas.
4. Normalize headers, sender, subject, text and sanitized HTML; extract OTP heuristically.
5. Deduplicate: Message-ID scoped to the inbox; content fingerprint fallback when no Message-ID exists (missing ID is never a match).
6. Reserve a message slot (mailbox cap); release it on any later failure.
7. Persist message + attachments + outbox rows in one D1 batch.
8. Permanent problems call `setReject()` once (5xx). Transient D1/storage failures throw `TransientIngestError` so Cloudflare returns a temporary 4xx and the sender retries. Never `waitUntil()` from the email handler.

## Telegram update flow
1. Receive HTTPS webhook update.
2. Verify `X-Telegram-Bot-Api-Secret-Token` with a constant-time comparison; 401 on mismatch.
3. Validate update shape and private-chat type; ignore other update types.
4. Deduplicate `update_id` via `processed_updates` before any effect.
5. Resolve Telegram user ID; upsert presence (admin auto-approved, others pending).
6. Enforce pending/disabled gates before any dashboard or flow.
7. Route to user or admin handler; authorize actor and resource server-side on every operation.
8. Execute bounded domain operation; render or edit dashboard; acknowledge callbacks promptly.
9. `/refresh` opportunistically processes up to 3 outbox rows for that chat in `waitUntil`.

Updates are idempotent: a redelivered update_id performs no second effect.

## Persistence and delivery
D1 is the only application data store. The outbox decouples email ingestion from Telegram latency. Cron processes bounded batches (20 rows) using leases (120 s) to prevent concurrent workers from claiming the same pending job; `tryClaimRow` is an atomic conditional UPDATE.

Telegram delivery is at-least-once. A crash after Telegram accepts a message but before D1 records success can cause a duplicate retry. Do not promise exactly-once delivery.

## Attachment lifecycle
- Extract MIME attachment bytes within strict limits (512 KiB/file, 768 KiB/email, 20 MiB pending quota).
- Store pending bytes as D1 BLOBs (D1 max row/BLOB 2,000,000 bytes — verified against official limits).
- Notification rows deliver before attachment rows for the same message.
- Send using Telegram `sendDocument` (multipart upload, or `file_id` resend).
- On success, persist Telegram `file_id`, mark delivered and set BLOB to NULL.
- On transient failure, retain BLOB until retry limit (5) or TTL (24 h).
- On permanent failure or TTL expiry, remove BLOB and retain safe status/metadata.
- Manual resend uses saved `file_id` when available; a dedicated resend action re-enqueues the attachment row.

## Scheduling
The 5-minute Cron Trigger runs outbox processing, then bounded cleanup: expired inboxes (25/batch), disabled users' inboxes, stale attachment BLOBs, expired callbacks, old processed updates/outbox rows/rate limits, legacy sessions. Every step is capped and idempotent. Do not introduce Queues or Durable Objects without evidence D1 outbox + Cron is insufficient.

## Infrastructure constraints
- Worker name: `email` (never renamed/replaced).
- D1 binding: `DB`, database `tempmail-cfw` (`01a5c9c9-c319-48c0-8a3e-5cf990bdd8ea`).
- Account ID stays in `wrangler.toml`; no GitHub Actions account-ID secret.
- KV/AI bindings and static assets were removed with the legacy implementation.
- Do not add R2.
