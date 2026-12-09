# AGENTS.md — TempMail-CFW

Permanent operating contract for every coding agent, including Muse.

## Source of truth

Read `README.md`, `PRODUCT.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/TELEGRAM-BOT.md`, `docs/D1-SCHEMA.md`, `docs/SECURITY.md`, `docs/ROADMAP.md`, `docs/DEVELOPMENT.md` and `docs/DEPLOYMENT.md` before implementation.

The current product is Telegram-first. Legacy REST/OpenAPI material is historical and does not describe a supported public API.

## Engineering style

- Ponytail: smallest complete change; reuse platform APIs and installed dependencies.
- Inspect callers, tests, fixtures, configuration and exports before shared changes.
- Avoid speculative abstractions, unnecessary dependencies, fake data and dead controls.
- Preserve validation, data integrity, security and meaningful tests.
- Never claim checks passed unless actually executed.

## Product invariants

- Telegram is the only user-facing interface in v0.2.0; no standalone web panel or Mini App is included in the current release.
- A separate standalone web panel outside Telegram is planned only after the release. Do not start it as part of release preparation; wait for the owner to open that phase and approve its architecture.
- User and administrator dashboards are separate menu trees in the same bot.
- Exactly one administrator, configured by `TELEGRAM_ADMIN_ID`.
- Only approved users; no public registration.
- Telegram user ID is the canonical user identity and inbox ownership boundary.
- Email Routing is inbound-only; never add outbound SMTP or open-relay behavior.
- D1 is the only application database and temporary attachment-byte store.
- Do not introduce R2, KV, Durable Objects, Queues or external databases without explicit owner approval.
- Keep email-domain logic independent from Telegram update handlers.
- Callback data is untrusted. Verify actor, ownership, status and expiry on every operation.
- Expired/disabled users and inboxes lose access immediately, before Cron cleanup.
- Never rewrite a migration that may have reached a real database.

## Telegram rules

- Read current official Bot API docs before implementing request/response payloads.
- Use Rich Messages for structured dashboards where supported; set RTL for Persian.
- Keep sendMessage + Inline Keyboard fallback.
- Prefer editing the current dashboard message to avoid chat flooding.
- Callback data: 1–64 bytes, short action + opaque ID only; no secrets or user content.
- Acknowledge callback queries promptly.
- Handle stale callbacks and edit failures safely.
- Never log bot tokens, webhook secrets, complete email bodies or attachment bytes.

## Data and reliability

- Parameterized D1 queries and database uniqueness constraints.
- CSPRNG for generated addresses and opaque IDs.
- Deduplicate Telegram update_id and email Message-ID (with fallback fingerprint).
- D1 outbox with leases and bounded retries.
- Cleanup must be bounded, idempotent and retryable.
- Telegram delivery is at-least-once, not exactly-once; document the crash window.
- Keep attachment BLOB only until successful Telegram upload; then store file_id and clear BLOB.
- Enforce size limits before storage and forwarding.

## Secrets and deployment

- Never commit secrets, `.dev.vars`, bot tokens, Telegram IDs or Cloudflare credentials.
- `postal-mime` must stay at >= 4.2.1 unless an explicit owner decision changes it.
- Runtime Telegram values are Worker secrets; canonical production Actions also holds the source values for controlled synchronization.
- `wrangler.toml` is the portable template: no MHDLabs account or production D1 identifiers; its all-zero D1 placeholder is replaced by Cloudflare during resource provisioning.
- `wrangler.build.toml` is dry-run only and contains a dummy D1 UUID; never deploy it.
- `wrangler.production.toml` contains the existing MHDLabs production account/database identifiers. Only the canonical owner workflow may use it.
- Production Worker remains named `email`.
- Production deploy runs only through GitHub Actions from `main`; never run it manually.
- Production Actions jobs must remain guarded by `github.repository == 'MHDLabs/TempMail-CFW'`.
- No live production tests, webhook changes or real-user messages without explicit owner approval.
- D1 migrations are applied before production deployment. Prefer additive/backward-compatible migrations. Destructive migrations need explicit approval and backup/rollback plan.
- Tag pushes matching `v*` create Release assets; do not create a tag or Release without explicit owner approval.

## Phase discipline

Follow `docs/ROADMAP.md` in order. Before each phase, state scope, paths, assumptions and risks. Complete acceptance criteria and tests before reporting. Stop and ask if a decision could cause data loss. Keep docs, schema, tests and implementation synchronized.

## Verification and reporting

Run relevant checks: `npm run typecheck`, `npm test`, `npm run format:check`, portable Worker dry-run, and production-config dry-run when applicable.

Report in Persian: changes, files, checks and results, residual risks, and whether the push triggers production deployment. Never claim production behavior was verified without an authorized live test.

*Built with care by MHDLabs.*