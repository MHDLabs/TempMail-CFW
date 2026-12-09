# Roadmap: TempMail-CFW Telegram-first rebuild

## Status (2026-12-09)
**v0.2.0 runtime is deployed on the MHDLabs production Worker.** CI run [#48253498249](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498249) passed 165 tests, typecheck, format check and Wrangler dry-run. Production deployment, D1 migration application and Telegram webhook verification passed in [Deploy run #48253498174](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498174). Deployed runtime commit: `6c5cbe88ece98c35b249549dcfd76b9636780437`. After the portable/build/production config split and D1 migration deploy-script change, the production workflow passed in [run #48265330539](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48265330539) using the isolated production config.

The latest `main` commits after run #48265330539 contain documentation-only updates and do not trigger another production deployment. No Git tag or GitHub Release has been created. Real-user interaction, live Email Routing verification, unrestricted `npm audit` and load testing remain separate checks.
## Delivery rules
- Work on main unless owner requests another branch.
- Complete phases in order; each ends with tests and a Persian report.
- Keep docs, schema and implementation synchronized.
- Runtime changes pushed to main trigger GitHub Actions automatically.
- Never run a separate manual production deploy.
- No real Telegram user tests or live test emails without owner approval.

## Phase 0 — Repository audit and transition plan
- [x] Read route registration, services, repositories, migrations, tests, configuration and workflows.
- [x] Inventory legacy REST routes and every caller (no in-repo consumers beyond the deleted `web/` app; external consumers indeterminable from the repo — disclosed in docs/DECISIONS.md).
- [x] Confirm deployed Worker `email`, D1 database, KV, Email Routing and Cron usage from config (live dashboard state unverified).
- [x] Trace React/web assets and old R2/KV references; removal matrix produced and executed.
- [x] Preserve Worker name and D1 identity.
- [x] Remove web CI requirements (SPA removed).
- [x] Resolve baseline typecheck failures (legacy token API deleted with the old implementation; typecheck clean).
- [x] Review dependency findings: `npm audit` blocked in sandbox (403 `policy_denied`) before and after; manual advisory review found and fixed two `postal-mime` CVEs (upgrade to 4.2.1); `esbuild` dev-only advisory documented with justification. `npm audit` re-run from an unrestricted network remains open.
Acceptance: met, except live-dashboard confirmation and the unrestricted `npm audit` re-run (open items, disclosed).

## Phase 1 — Core domain and D1
- [x] Forward-only migration 0003 for users, domains, inboxes, messages, attachments, outbox, processed updates, interaction state and settings. Old migrations untouched.
- [x] Constraints/indexes and parameterized repositories.
- [x] User/domain/inbox/message services independent of Telegram.
- [x] Secure random addresses (CSPRNG), uniqueness, quotas, lifetime policy; configured-domain-only creation.
- [x] Expiry and disabled state enforced in every read path.
- [x] Unit and D1 integration tests (FakeDb + disposable-DB migration test).
Acceptance: met locally and on production D1 (0003 applied in Deploy run #22).

## Phase 2 — Telegram foundation and identity
- [x] Typed API models from official Bot API 10.5 docs (verified 2026-12-08).
- [x] Webhook and secret-token verification (constant-time, 401).
- [x] Webhook setup/lifecycle documented (docs/TELEGRAM-BOT.md); registration itself is an owner action.
- [x] `update_id` deduplication; webhook returns 503 on handler/D1 failure so Telegram can retry.
- [x] Private chats and `message`/`callback_query` updates only.
- [x] API transport, timeout through response-body parsing and error classification (retryable/permanent, `retry_after`).
- [x] Callback acknowledgement/routing via D1 registry.
- [x] Pending/approved/disabled users; one admin bootstrapped from `TELEGRAM_ADMIN_ID`.
- [x] Webhook, duplicate-update and authorization tests.
Acceptance: implementation and webhook registration verified; live `/start` response remains untested.

## Phase 3 — Onboarding and user dashboard
- [x] /start, language selection and access-pending states.
- [x] Persian/English dictionaries (full coverage, ~120 keys).
- [x] User navigation tree and Rich Message renderer (`html` mode, RTL).
- [x] Dashboard message edit/recovery and stale callback handling.
- [x] Navigation/localization tests (button-driven flow test included).
Acceptance: met locally.

## Phase 4 — Inbox creation and management
- [x] Random/custom local-part flows; enabled-domain selection; global uniqueness + alternatives; lifetime within global/per-user bounds; list/detail/refresh/expiry change/deletion; global quota + per-user overrides; ownership/concurrency/lifecycle tests.
Acceptance: met locally.

## Phase 5 — Email ingestion
- [x] Email Routing → domain services; bounded MIME parsing; recipient validation; header/sender/subject/text/sanitized-HTML normalization; Message-ID + fingerprint dedupe; OTP heuristic; single-batch persistence; transient/permanent failure classification per verified Cloudflare semantics; MIME fixture and failure tests.
Acceptance: met locally. Live Email Routing rule unverified (owner dashboard check).

## Phase 6 — Rich inbox and message experience
- [x] New-mail notification screen; message list newest-first; message detail with safe body rendering; OTP display/copy; prev/next, refresh, back, search; dashboard editing; renderer + callback authorization tests.
Acceptance: met locally.

## Phase 7 — Attachment delivery
- [x] Bytes within strict limits; D1 BLOB storage; per-file/per-message/global limits; `sendDocument` upload + file_id persistence; BLOB deletion after success; bounded retry; manual resend by file_id; TTL cleanup; suspicious-file warning; crash-window/duplicate-send tests.
Acceptance: met locally (D1 BLOB limits verified against official D1 limits: 2,000,000 bytes/row).

## Phase 8 — Separate administrator dashboard
- [x] Separate admin navigation; user list/add/approve/inspect/disable/remove; global limits + per-user overrides; domain management; global settings; delivery queue/failure inspection; service status and statistics; confirmations + audit records; admin authorization tests.
Acceptance: met locally.

## Phase 9 — Reliability, privacy and operations
- [x] Per-row outbox lease start times, retry classification/backoff/429 handling; scheduled cleanup; user disable/delete lifecycle; health summary; D1 rate limits; safe logging.
- [x] Lease fencing tokens added in migration 0005; terminal state updates require the current claim token.
- [ ] Inbox-creation and global pending-attachment quotas still use read-then-write checks and need atomic reservation for concurrent requests.
- [ ] Worker size/load tests: not performed. Dry-run bundle is 377 KiB; no load test was run against a live Worker. Deferred: no live test without owner approval.
Acceptance: met except load testing (open, disclosed).

## Phase 10 — Legacy removal and cleanup
- [x] React SPA and web build pipeline removed; obsolete auth/session routes removed; REST endpoints removed (no shim retained — deliberate break, disclosed); KV code/binding removed; R2 references/dependencies removed (`hono` dropped; `r2_key` legacy columns retained only as inert DB columns); historical migrations preserved; OpenAPI/API docs marked historical/retired; static assets configuration removed; CI/package scripts updated.
Acceptance: met. External-consumer confirmation remains an owner check.

## Phase 11 — Production readiness
- [x] Full tests, typecheck, format check and Worker dry-run pass locally.
- [x] Migrations, permissions and deployment ordering reviewed.
- [x] GitHub Actions secrets and secret synchronization documented (4 secrets; production account ID isolated in `wrangler.production.toml`).
- [x] Telegram webhook setup instructions documented.
- [x] Security and retention review (docs/SECURITY-AUDIT.md, docs/DATA-RETENTION.md).
- [x] CHANGELOG/release checklist updated with honest verification status.
- [x] CI green on runtime commit (165 tests; run #48253498249).
- [x] Automatic deployment and remote migrations verified in run #48253498174.
- [x] Final report distinguishes deployment evidence from remaining live checks.
Acceptance: production deployment and webhook setup were verified in run #48253498174. Remaining operational checks are listed above; no unapproved live test is claimed.

## Post-audit hardening (2026-12-09)
- [x] D1 errors are no longer treated as duplicate Telegram updates.
- [x] Authorized callback IDs are consumed after the first execution.
- [x] User deletion removes all owned inboxes and dependent records without a 200-row cap.
- [x] MIME RIFF subtype detection, stream failure classification, attachment terminal states and no-Message-ID fingerprints include attachment content.
- [x] Inbox search traverses all owned inbox pages instead of only the first 500.
- [x] Telegram request timeout remains active while parsing the response body.
- [x] Disabled Inbox attachments are not delivered and are marked skipped.
- [x] Production webhook processing completes before HTTP 200; transient handler failures return 503 for Telegram retry.

## Definition of done
Every phase has evidence, tests pass, docs match implementation, the existing email Worker deploys via Actions, and remaining operational limitations are disclosed. Live deployment evidence is the only outstanding part.


## Release packaging (2026-12-09)
- [x] Split portable `wrangler.toml` from MHDLabs production config.
- [x] Restrict production deploy and diagnostics workflows to the canonical repository.
- [x] Add tag-triggered workflow to build a single-file Worker and publish release assets.
- [x] Document Cloudflare Deploy button and manual Dashboard installation.
- [ ] Validate the Cloudflare Deploy button and manual bundle in a separate Cloudflare account before the first public release.
- [ ] Owner approval to create the first version tag and GitHub Release.


## Phase 12 — Standalone web panel (post-release; not started)
- [ ] Begin only after the v0.2.0 GitHub Release is published and the owner explicitly opens this phase.
- [ ] Define the standalone panel's purpose, user journeys, and relationship to the Telegram bot.
- [ ] Design authentication/session handling, API boundary, authorization, ownership and abuse controls before implementation.
- [ ] Choose the deployment target and frontend stack only after the architecture is agreed.
- [ ] Reuse domain services where appropriate; do not restore the retired React panel, Hono routes or legacy auth as-is.
- [ ] Add dedicated security review, tests and deployment documentation before launch.

This phase is intentionally not part of the current release. No web-panel code is being implemented in this release-preparation work.
