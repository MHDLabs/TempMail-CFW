# Production release checklist

Status key: [x] verified locally 2026-12-08 · [ ] requires push to `main` / owner action. Nothing below claims a live check that did not happen.

## Repository and code
- [x] Roadmap acceptance criteria are met in source (Phases 0–10; Phase 11 live items open).
- [x] npm run typecheck, npm test (148 passed) and npm run format:check pass.
- [x] Worker dry-run/build succeeds (D1-only bindings).
- [x] Legacy web build removed from CI; SPA deleted.
- [x] No secrets/local environment files are committed.
- [x] Documentation matches implementation (2026-12-08 sync).

## D1 and data
- [x] New migration (0003) is forward-only; no historical migration edited; tested on a disposable DB.
- [x] Migration order is compatible with deployed code (0001 → 0002 → 0003).
- [x] Ownership, expiry, deduplication and cleanup tests pass.
- [ ] Production schema and migration history inspected via `wrangler d1 migrations list` (owner/CI action).
- [ ] Backup/rollback plan exists for destructive migrations (none in this release — 0003 is additive only).

## Telegram
- [x] Webhook secret verification and update deduplication tested.
- [x] Admin ID fixed by Worker secret; admin checks are server-side.
- [x] User/admin dashboards are separate.
- [x] Rich Message fallback works (tested with forced permanent rich failure).
- [x] Persian RTL and English localization verified in tests (dictionaries + `is_rtl` + Asia/Tehran dates).
- [x] Callback authorization tested (ownership, expiry, admin-kind, gates).
- [ ] Webhook registered with `setWebhook` + secret_token (owner action after secret sync).
- [ ] No real-user tests without owner approval (none performed).

## Email and attachments
- [x] MIME parsing bounded; transient D1 errors handled correctly (throw, never `setReject`).
- [x] Attachment limits enforced before BLOB storage; content validated by magic bytes.
- [x] Successful Telegram uploads delete raw BLOBs (tested).
- [x] Retry exhaustion and TTL cleanup work (tested).
- [x] No R2 or outbound SMTP dependency remains.
- [ ] Email Routing points to Worker `email` (owner dashboard check).
- [ ] Real inbound mail test (owner-approved only).

## GitHub Actions and Cloudflare
- [x] Workflows updated: CI drops web steps and adds dry-run; deploy drops the web build step.
- [ ] CLOUDFLARE_API_TOKEN secret exists and is narrowly scoped (owner check).
- [ ] TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_ID and TELEGRAM_WEBHOOK_SECRET exist (owner check).
- [x] Account ID remains in wrangler.toml; no account-ID secret required.
- [x] Workflow targets existing Worker `email`; concurrency group serializes deploys.
- [ ] D1 migrations run before Worker deployment (verified only from the next CI run's logs).
- [ ] Latest main deployment succeeded (pending push).

## Dependency security
- [x] `postal-mime` >= 4.2.1 (CVE-2026-125756, CVE-2026-124016 fixed).
- [ ] `npm audit` re-run from an unrestricted network (blocked in the dev sandbox: 403 `policy_denied`).

## Evidence
- [ ] Workflow URL and commit SHA recorded (pending push).
- [ ] Wrangler accepted Worker deployment (pending push).
- [ ] Webhook configuration verified only with owner approval.
- [ ] Real inbound mail/Telegram test performed only with owner approval.
- [x] Unverified behavior explicitly listed (this file + docs/ROADMAP.md + CHANGELOG.md).
