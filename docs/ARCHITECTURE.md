# Architecture: Telegram-first TempMail-CFW

## Status

Implemented in source on `main` (v0.2.0). The latest runtime commit was deployed to the MHDLabs production Worker `email`; see [Roadmap](ROADMAP.md) for CI/deployment evidence and remaining live checks.

## Runtime topology

External sender → Cloudflare Email Routing → Cloudflare Worker `email()` → D1 → (outbox) → Telegram Bot API.

Telegram webhook → Worker `POST /telegram` → user dashboard OR separate administrator dashboard.

Cron Trigger (every 5 minutes) → bounded outbox retry + expiry cleanup.

No separate web frontend, public API service, R2 bucket, outbound SMTP or external queue is part of the current product. The only application binding is D1 (`DB`); configuration variables seed defaults.

## Module layout

- `src/index.ts` — fetch/email/scheduled entry points; HTTP surface is `POST /telegram` and `GET /health`.
- `src/config.ts` — settings precedence (D1 > env seed > defaults), admin parsing and Telegram config validation.
- `src/types/env.ts` — `Env`, `Settings`, row types and setting defaults.
- `src/i18n/` — Persian/English dictionaries, RTL/date/duration formatting (Asia/Tehran).
- `src/email/` — bounded MIME parsing, HTML sanitization and attachment validation.
- `src/repositories/` — parameterized D1 access.
- `src/services/` — inbox lifecycle, email ingestion, durable delivery, cleanup, rate limits and OTP extraction.
- `src/telegram/` — typed Bot API transport, Rich Message renderer, fallback presenter, callback registry, screens and handlers.
- `src/utils/` and `src/security/` — validation, errors, logging and CSPRNG helpers.
- `migrations/` — forward-only D1 schema history (0001–0005).
- `tests/` — fake D1, fake Telegram API, fixtures and migration tests.

## Deployment configuration

- `wrangler.toml` is the portable template used by the Cloudflare Deploy button. It contains no MHDLabs account ID or production database ID; its D1 binding contains an all-zero placeholder ID that Cloudflare replaces with the newly provisioned database ID.
- `wrangler.build.toml` is a build-only dry-run config with a dummy D1 UUID. Never deploy it; CI and the Release bundler use it only to produce the Worker bundle.
- The `npm run deploy` script applies D1 migrations using the `DB` binding before deploying. The canonical MHDLabs production workflow uses its own explicit migration/deploy steps.
- `wrangler.production.toml` contains the existing MHDLabs production account/database identifiers. It is used only by the canonical owner repository's production Actions workflow.
- Production Actions jobs are guarded by the exact repository name `MHDLabs/TempMail-CFW`; clones can run CI and Cloudflare Workers Builds without receiving or attempting to use the owner's production credentials.

## Inbound email flow

1. Email Routing invokes the Worker email handler.
2. Validate size, recipient syntax, active configured domain, inbox lifecycle and owner.
3. Read raw bytes within configured limits and parse MIME.
4. Normalize headers, sender, subject, text and sanitized HTML; extract OTP heuristically.
5. Deduplicate by Message-ID scoped to inbox, with a content fingerprint fallback.
6. Reserve a message slot; release it if a later step fails.
7. Persist message, attachments and outbox rows in one D1 batch.
8. Permanent problems reject once; transient storage failures throw so the sender can retry.

## Telegram update flow

1. Receive HTTPS webhook update.
2. Verify `X-Telegram-Bot-Api-Secret-Token`.
3. Validate update shape and private-chat type.
4. Claim `update_id` in D1 before side effects.
5. Resolve Telegram identity and enforce pending/disabled gates.
6. Authorize actor and resource server-side for every operation.
7. Execute bounded operation, render/update dashboard and acknowledge callbacks promptly.
8. Return HTTP 503 on processing failures so Telegram can retry.

A failure after an external side effect can still cause at-least-once re-execution; exactly-once delivery is not promised.

## Persistence and delivery

D1 is the only application store. The outbox decouples email ingestion from Telegram latency. Cron processes bounded batches with leases and lease tokens. Completion/retry/failure updates must match the current lease token so an expired worker cannot overwrite a newer claimant.

## Attachment lifecycle

- Parse attachments within strict limits (512 KiB/file, 768 KiB/email, 20 MiB pending quota).
- Store pending bytes temporarily as D1 BLOBs.
- Deliver notification before attachment rows for the same message.
- Send with Telegram `sendDocument`.
- On success, persist Telegram `file_id`, mark delivered and clear raw BLOB bytes.
- On transient failure, retry within the configured attempt/TTL bounds.
- On permanent failure or expiry, remove raw bytes and retain safe metadata/status.

## Scheduling

The five-minute Cron Trigger processes the outbox, then bounded cleanup of expired inboxes, stale attachments, callbacks, processed updates, old outbox rows and rate limits. Operations are bounded and idempotent.

## Infrastructure constraints

- Production Worker: `email`; never rename or replace it.
- Production D1 binding: `DB`; database `tempmail-cfw`.
- Portable installs must create their own D1 database and bind it as `DB`.
- Never introduce R2, KV, Durable Objects or Queues without an explicit owner decision.
