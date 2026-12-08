# Architecture — Telegram-first TempMail-CFW

## Status
This is the target architecture. The current main branch is still the earlier web/API implementation. Phase 0 must reconcile the source tree and deployment configuration with this design.

## Runtime topology
External sender → Cloudflare Email Routing → Cloudflare Worker email → D1 → Telegram Bot API.

Telegram webhook → Worker webhook handler → user dashboard OR separate administrator dashboard.

Cron Trigger → bounded outbox retry + expiry cleanup.

No separate web frontend, public API service, R2 bucket, outbound SMTP or external queue is part of the target design.

## Application boundaries
- Email domain: recipient validation, MIME parsing, sanitization, deduplication, persistence and attachment extraction.
- Inbox domain: address generation, uniqueness, ownership, limits, lifetime and lifecycle.
- User domain: Telegram identity, approval state, language and per-user overrides.
- Telegram adapter: update parsing, callback routing, Rich Message rendering, fallback and API transport.
- Notification/delivery domain: outbox, retry, lease and Telegram message/file delivery.
- Admin domain: privileged user, domain, setting and operational actions.
- Persistence: parameterized D1 repositories and migration history.

Telegram handlers call domain services. Email ingestion must never depend on Telegram update state.

## Inbound email flow
1. Email Routing invokes Worker email handler.
2. Validate recipient domain and local part.
3. Reject/defer oversized or unavailable input according to Cloudflare Email Worker semantics.
4. Parse MIME with bounded memory and size limits.
5. Normalize headers, sender, subject, text and sanitized HTML.
6. Resolve active inbox and verify expiry and owner state.
7. Deduplicate using Message-ID or stable fallback fingerprint.
8. Persist message and attachment metadata in a D1 batch/transaction where possible.
9. Add notification job to D1 outbox.
10. Acknowledge inbound event only after durable persistence.

A transient D1 failure must not be converted into permanent rejection without verifying Cloudflare retry semantics.

## Telegram update flow
1. Receive HTTPS webhook update.
2. Verify X-Telegram-Bot-Api-Secret-Token.
3. Validate update shape and supported chat type.
4. Deduplicate update_id.
5. Resolve Telegram user ID and status.
6. Route to user or admin handler.
7. Authorize actor and resource on the server.
8. Execute bounded domain operation.
9. Render or edit dashboard.
10. Acknowledge callbacks promptly.

Updates must be idempotent.

## Persistence and delivery
D1 is the only application data store. The outbox decouples email ingestion from Telegram latency. Cron processes bounded batches using leases to prevent concurrent workers from claiming the same pending job.

Telegram delivery is at-least-once. A crash after Telegram accepts a message but before D1 records success can cause a duplicate retry. Do not promise exactly-once delivery.

## Attachment lifecycle
- Extract MIME attachment bytes within strict limits.
- Store pending bytes as D1 BLOBs.
- Send using Telegram sendDocument.
- On success, persist Telegram file_id, mark delivered and remove raw BLOB.
- On transient failure, retain BLOB until retry limit or TTL.
- On permanent failure or TTL expiry, remove BLOB and retain safe status/metadata if useful.
- Manual resend uses saved file_id when available.

## Scheduling
Use the existing Cron Trigger for outbox processing, attachment retry, expiry and cleanup of messages, BLOBs, processed update IDs and interaction state. Do not introduce Queues or Durable Objects without evidence D1 outbox + Cron is insufficient.

## Infrastructure constraints
- Worker name: email.
- Existing D1 binding name: DB; confirm actual resource ID before changing configuration.
- Preserve account ID in wrangler.toml; no GitHub Actions account-ID secret.
- Remove old KV and static assets only after auditing callers and deployed behavior.
- Do not add R2.
