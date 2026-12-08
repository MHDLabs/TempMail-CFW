# Changelog

## 0.2.0 — Telegram-first implementation (2026-12-08)

### Implemented
- Telegram-only interface: webhook with secret-token verification (constant-time), update deduplication, private-chat-only handling, typed Bot API 10.5 transport with timeout/error/rate-limit classification.
- Rich Message dashboards (`sendRichMessage`, verified `html` mode, `is_rtl` for Persian) with standard `sendMessage` + inline keyboard fallback; dashboard editing with replacement fallback; opaque D1 callback registry (24 h TTL, 15 min confirmations), ownership/expiry/admin re-checked server-side on every callback.
- User flows: onboarding (pending/approved/disabled), per-user fa/en language, inbox create (random CSPRNG + custom with global uniqueness and alternatives), active-domain selection, lifetime choice within admin limits, list/detail/refresh/search, message detail with OTP/body/attachments/prev-next, extend/delete/disable.
- Admin flows (separate tree): users search/view/add-authorize/disable/remove with confirmations and audit log, per-user limit overrides, global settings editing, domains add/enable/disable, outbox inspection/retry, statistics.
- Email pipeline: recipient/domain/ownership/lifecycle validation, bounded MIME parsing (postal-mime 4.2.1), HTML sanitization, attachment content validation (magic bytes, warn-never-block), Message-ID + fingerprint deduplication, single D1 batch persistence (message + attachments + outbox), correct transient-vs-permanent failure semantics (throw for 4xx retry, `setReject` only for permanent 5xx).
- Reliability: D1 outbox with leases, bounded retries (5 attempts, exponential backoff + jitter, `retry_after`), notification-before-attachment ordering, file_id resend, bounded idempotent cleanup (5-minute cron), D1 rate limits, manual refresh/resend.
- D1 schema: migration `0003_telegram.sql` (users, user_limits, settings, notification_outbox, processed_updates, ui_state, callbacks, rate_limits, audit_log; inbox/message/attachment/domain extensions). Migrations 0001/0002 untouched.
- Legacy removal: React SPA (`web/`), Hono REST routes, panel-password/session auth, KV/AI bindings and static assets removed. HTTP surface is now only `POST /telegram` and `GET /health`. `postal-mime` upgraded 2.4.3 → 4.2.1 (CVE-2026-125756, CVE-2026-124016).
- Tests: 148 automated tests (FakeDb SQL double + fake Telegram API + disposable-DB migration test), covering authorization/ownership, quotas, ingestion, dedupe, delivery/leases/backoff, callbacks, webhook security, cleanup idempotency and migrations.

### Verification status (honest)
- Local: `npm run typecheck`, `npm test` (148 passed), `npm run format:check`, Wrangler dry-run — all pass on 2026-12-08.
- NOT verified: GitHub Actions CI status, remote D1 migration application, production Worker deployment, live Telegram/Email Routing behavior. These require a push to `main` and owner-approved live testing; nothing here claims them.

## Unreleased — Telegram-first transition (historical)

### Product direction
- Replaced web/API-first product description with Telegram-first requirements.
- Defined separate user and administrator dashboards in the same Telegram bot.
- Set Cloudflare Worker email as the existing production target.
- Defined D1-only application storage and temporary attachment BLOB lifecycle.
- Excluded standalone web panel, Mini App, public REST API, R2 and outbound SMTP.

### Documentation
- Reworked product, architecture, security, database, retention and development documentation.
- Replaced inaccurate completed roadmap with verifiable implementation phases.
- Added Telegram Bot API/Rich Message requirements and deployment/secret management guide.

### Automation
- Added automatic production deployment for runtime changes pushed to main.
- Deployment applies pending D1 migrations before updating the existing Worker.
- Documentation-only commits do not trigger Worker deployment.
