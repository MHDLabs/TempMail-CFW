# Roadmap — TempMail-CFW Telegram-first rebuild

## Status
**Preparation only.** Current main still contains the legacy web/API implementation. Telegram bot functionality is not implemented. Do not mark a phase complete until code and tests prove its acceptance criteria.

## Delivery rules
- Work on main unless owner requests another branch.
- Complete phases in order; each ends with tests and a Persian report.
- Keep docs, schema and implementation synchronized.
- Runtime changes pushed to main trigger GitHub Actions automatically.
- Never run a separate manual production deploy.
- No real Telegram user tests or live test emails without owner approval.

## Phase 0 — Repository audit and transition plan
Tasks:
- [ ] Read route registration, services, repositories, migrations, tests, configuration and workflows.
- [ ] Inventory legacy REST routes and every caller.
- [ ] Confirm deployed Worker email, D1 database, KV, Email Routing and Cron usage.
- [ ] Identify external clients using the old API.
- [ ] Trace React/web assets and old R2/KV references.
- [ ] Preserve Worker name and D1 identity.
- [ ] Produce removal/migration matrix.
- [ ] Remove web CI requirements only when SPA is intentionally removed.
- [ ] Resolve existing CI baseline typecheck failures before enabling production deploys: inboxService.ts returns a result missing local_part; inboxService.test.ts imports a missing extractBearer export and supplies an AppConfig field that no longer exists.
- [ ] Review the current npm audit baseline (14 reported vulnerabilities: 3 moderate, 9 high, 2 critical); prioritize production-impacting issues and do not use blind force upgrades.
Acceptance: current-vs-target inventory; no guessed resource IDs; no known active caller silently broken; typecheck passes; dependency findings are reviewed.

## Phase 1 — Core domain and D1
- [ ] Inspect live/local schema and migration history.
- [ ] Add forward-only migrations for users, domains, inboxes, messages, attachments, outbox, processed updates, interaction state and settings.
- [ ] Add constraints/indexes and parameterized repositories.
- [ ] Implement user/domain/inbox/message services.
- [ ] Implement secure random addresses, uniqueness, quotas and lifetime policy.
- [ ] Enforce expiry and disabled state in every read path.
- [ ] Add unit and D1 integration tests.
Acceptance: services independent from Telegram; ownership, uniqueness, expiry and quota tests pass; old migrations untouched; migration tested against a copy.

## Phase 2 — Telegram foundation and identity
- [ ] Define typed API models from current official Bot API docs.
- [ ] Implement webhook and secret-token verification.
- [ ] Document webhook setup/lifecycle.
- [ ] Deduplicate update_id.
- [ ] Handle private chats and required updates only.
- [ ] Implement API transport, timeout and error classification.
- [ ] Implement callback acknowledgement/routing.
- [ ] Implement pending/approved/disabled users.
- [ ] Bootstrap one admin from TELEGRAM_ADMIN_ID.
- [ ] Test webhook, duplicate update and authorization.
Acceptance: invalid secret rejected; duplicate update not reprocessed; unapproved users denied; no admin escalation path.

## Phase 3 — Onboarding and user dashboard
- [ ] /start, language selection and access-pending states.
- [ ] Persian/English dictionaries.
- [ ] User navigation tree and Rich Message renderer.
- [ ] RTL for Persian and regular-message fallback.
- [ ] Dashboard message edit/recovery and stale callback handling.
- [ ] Navigation/localization tests.
Acceptance: approved users navigate; pending/disabled users denied; RTL and fallback work.

## Phase 4 — Inbox creation and management
- [ ] Random/custom local-part flows.
- [ ] Enabled-domain selection.
- [ ] Global address uniqueness and alternatives on conflict.
- [ ] Lifetime within global/per-user bounds.
- [ ] Inbox list/detail, refresh, expiry change and deletion.
- [ ] Global quota and per-user overrides.
- [ ] Ownership/concurrency/lifecycle tests.
Acceptance: users only access their inboxes; conflicts are safe; expiry revokes access immediately.

## Phase 5 — Email ingestion
- [ ] Connect Email Routing to domain services.
- [ ] Bounded MIME parsing and recipient validation.
- [ ] Normalize sender, subject, date, text and sanitized HTML.
- [ ] Message-ID and fallback deduplication.
- [ ] OTP heuristic.
- [ ] Persist message/attachment metadata and notification outbox.
- [ ] Classify transient/permanent failures.
- [ ] Verify Cloudflare Email Worker retry/reject semantics.
- [ ] MIME fixture and ingestion failure tests.
Acceptance: no duplicate app records; invalid recipients do not leak data; transient D1 errors are not incorrectly treated as permanent rejection.

## Phase 6 — Rich inbox and message experience
- [ ] New-mail notification.
- [ ] Inbox message list, newest first.
- [ ] Message detail Rich Message and safe body rendering.
- [ ] OTP display/copy.
- [ ] Previous/next, refresh, back and simple search.
- [ ] Edit dashboard message where possible.
- [ ] Renderer snapshots and callback authorization tests.
Acceptance: users read and navigate mail without web panel; sender content cannot inject trusted bot markup/actions.

## Phase 7 — Attachment delivery
- [ ] Extract bytes within strict limits.
- [ ] Store pending bytes as D1 BLOB.
- [ ] Enforce per-file, per-message and global pending limits.
- [ ] sendDocument upload and file_id persistence.
- [ ] Delete raw BLOB after successful upload.
- [ ] Retry transient failures; manual resend by file_id.
- [ ] TTL cleanup and suspicious-file warning.
- [ ] Test crash window and duplicate-send behavior.
Acceptance: success leaves no raw BLOB; failures retry boundedly; manual resend works; no R2/public URL.

## Phase 8 — Separate administrator dashboard
- [ ] Separate admin navigation.
- [ ] User list/add/approve/inspect/disable/remove.
- [ ] Global limits and per-user overrides.
- [ ] Domain management.
- [ ] Global settings.
- [ ] Delivery queue/failure inspection.
- [ ] Service status and real statistics.
- [ ] Confirmation for destructive actions and audit records.
- [ ] Admin authorization tests.
Acceptance: only configured admin accesses admin operations; every mutation is validated/auditable.

## Phase 9 — Reliability, privacy and operations
- [ ] D1 outbox leases and concurrency safety.
- [ ] Retry classification/backoff/429 handling.
- [ ] Scheduled cleanup for all expiring data.
- [ ] User disable/delete lifecycle.
- [ ] Health summary without sensitive content.
- [ ] Rate limits and abuse protection.
- [ ] Safe structured logging.
- [ ] Worker size/load tests.
- [ ] Document at-least-once semantics.
Acceptance: retries/cleanup bounded and observable; adversarial ownership tests pass; no sensitive logs.

## Phase 10 — Legacy removal and cleanup
- [ ] Remove React SPA and web build pipeline.
- [ ] Remove obsolete auth/session routes.
- [ ] Remove REST endpoints not explicitly retained.
- [ ] Remove unused KV code/binding.
- [ ] Remove R2 references/dependencies.
- [ ] Preserve historical migrations.
- [ ] Mark OpenAPI/old docs historical or retire them.
- [ ] Remove Worker static assets configuration.
- [ ] Update CI/package scripts.
Acceptance: no dead web/admin code or accidental R2/KV dependency; Worker remains email; docs match shipped behavior.

## Phase 11 — Production readiness
- [ ] Full tests, typecheck, format check and Worker dry-run.
- [ ] Review migrations, permissions and deployment ordering.
- [ ] Verify GitHub Actions secrets and secret synchronization.
- [ ] Verify Telegram webhook setup instructions.
- [ ] Security and retention review.
- [ ] Update CHANGELOG/release checklist.
- [ ] Final Persian report with unverified live checks disclosed.
Acceptance: CI green; automatic deployment valid; no manual deploy for routine code updates; no unapproved live test claimed.

## Definition of done
Every phase has evidence, tests pass, docs match implementation, the existing email Worker deploys via Actions, and remaining operational limitations are disclosed.
