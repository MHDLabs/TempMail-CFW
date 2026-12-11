# Security audit — Telegram-first implementation (2026-12-09)

## Status: implementation audit from code + tests, not a certification
This audit covers the Telegram-first implementation in source (v0.2.0). It is based on code review and the automated test suite (165 tests), not on a live production review. Production deployment and webhook registration are verified by [run #48253498174](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498174). The isolated production configuration and the D1 migration deployment changes were verified again in [run #48265330539](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48265330539). No live penetration test, load test, or user interaction test was performed.

The 2026-11-06 audit covered the previous web/API feature branch and is superseded for the current architecture; its findings about the legacy panel do not apply (the panel is deleted).

## Controls verified by tests
| Control | Evidence |
|---|---|
| Webhook secret verification (constant-time, 401 on mismatch/missing) | `tests/security.test.ts` |
| Update deduplication and failure retry (503 on processing failure) | `tests/handler.test.ts`, `tests/security.test.ts` |
| Admin ID immutability / server-side admin-kind checks | `tests/handler.test.ts` (non-admin admin callbacks rejected, `/adduser` no-op) |
| Approval gates (pending/disabled denied immediately) | `tests/handler.test.ts`, `tests/ingest.test.ts`, `tests/delivery.test.ts` |
| Cross-user inbox/message isolation | `tests/inboxService.test.ts`, `tests/handler.test.ts` (other owner's inbox never leaked) |
| Callback ownership, expiry, stale-data handling | `tests/handler.test.ts`, `tests/callbacks.test.ts` |
| HTML sanitization + script/style stripping in text conversion | `tests/sanitize.test.ts`, `tests/email.test.ts` |
| MIME parsing bounds, attachment validation, size limits | `tests/parse.test.ts`, `tests/attachments.test.ts`, `tests/ingest.test.ts` |
| Outbox per-row lease timing, retry/backoff, 429 `retry_after`, permanent-failure handling, crash-window reclaim | `tests/delivery.test.ts` |
| Inbox expiry/deletion immediacy, cleanup idempotency | `tests/inboxService.test.ts`, `tests/cleanup.test.ts` |
| Migrations on disposable DB, partial unique dedupe indexes | `tests/migration.test.ts` |
| Transient-vs-permanent email failure semantics | `tests/security.test.ts`, `tests/ingest.test.ts` |
| Rate limiting (D1, fail-open on storage failure) | code review (`src/services/rateLimit.ts`); no dedicated test — see residual risks |

## Findings fixed during this implementation
1. **Domain materialization hole (fixed):** `ensureDomain` auto-created a domain row for any name, so inbox creation could succeed for domains Email Routing does not serve. Fixed: creation requires a D1 row or an env-seed name (D-033). Test: `tests/inboxService.test.ts` ("rejects unknown domains").
2. **Settings clamp (fixed):** pathological env/admin values (`min > max`) broke the min ≤ default ≤ max invariant. Fixed in `loadSettings`. Test: `tests/config.test.ts`.
3. **`htmlToText` script/style leakage (fixed):** the text converter kept script/style bodies if fed unsanitized HTML. Fixed: strips `<script>`/`<style>` blocks first (defense in depth; production input is sanitized first anyway). Test: `tests/sanitize.test.ts`.
4. **`postal-mime` CVEs (fixed by upgrade):** 2.4.3 → 4.2.1. CVE-2026-125756 (High, 8.2: sender spoofing via address-parser domain truncation) and CVE-2026-124016 (Medium, 6.9: algorithmic-complexity DoS via deeply nested multipart). The parser handles untrusted inbound mail, so both were production-relevant. A nested-multipart regression test was added (`tests/parse.test.ts`). Do not downgrade below 4.2.1 (D-034).

## Additional findings fixed on 2026-12-09
1. D1 failures during update claiming now propagate instead of being mistaken for duplicate update IDs; failed webhook processing returns HTTP 503 so Telegram can retry.
2. Authorized callback records are consumed before dispatch to prevent repeated state-changing actions.
3. Account deletion now removes all owned inboxes, messages, attachments, outbox records and account state in one D1 batch, without a 200-inbox cap.
4. Attachment terminal states are synchronized when delivery is skipped or permanently fails; disabled inboxes do not receive attachment-only deliveries.
5. RIFF/WebP/WAV detection, MIME stream error classification, Telegram response-body timeout, fallback email fingerprinting and complete inbox search were corrected.
6. Outbox lease tokens (migration 0005) now fence stale workers from updating a row reclaimed by a newer worker.
7. Callback acknowledgement is sent before dashboard editing/replacement.

## Reviewed and accepted (no change)
- **At-least-once delivery:** duplicate Telegram sends are possible in the crash window (Telegram accept → crash → D1 not updated → retry). Mitigated by leases and dedupe; documented in ARCHITECTURE.md and DATA-RETENTION.md. Not fixable without a cross-system transaction, which does not exist.
- **Rate-limit fail-open:** if D1 rate-limit storage fails, requests proceed with a warning log. Availability trade-off for non-critical paths; hard quotas (inbox counts, uniqueness) are enforced by constraints regardless.
- **Legacy columns retained:** `html_r2_key`, `raw_r2_key`, `r2_key`, `token_hash`, `sessions` remain in the schema for backward compatibility. No code path reads them as credentials or object-store keys (new attachments use `meta:<id>` placeholder; Telegram identity replaces tokens).
- **Webhook secret comparison:** constant-time over equal-length strings; length mismatch short-circuits (standard practice; the secret is high-entropy and the length is not sensitive).
- **No secret/body logging:** `src/utils/log.ts` logs metadata only; verified by grep — no token, webhook secret, body, or attachment bytes in log calls. (Grep-level assurance, not a test.)

## Residual risks / open items
- **Outbox external side-effect window:** lease tokens prevent stale workers from overwriting a newer claimant's D1 state, but cannot undo a Telegram send accepted just before lease expiry. Keep leases longer than API timeouts and treat the remaining cross-system crash window as at-least-once.
- **Concurrent quotas:** active Inbox count and global pending attachment bytes are checked before inserts, not reserved atomically. Concurrent requests can exceed the configured quota. Use atomic D1 reservation/conditional insert semantics.
- **Webhook retry semantics:** processing is now synchronous and returns 503 on errors, but an error after a side effect and before completion can lead to at-least-once re-execution. A durable update queue with per-update processing state would provide stronger recovery.
- **`npm audit` unverified:** blocked in the development sandbox (registry 403 `policy_denied`) both before and after the changes. The historical "14 findings" claim is unverified. Re-run from an unrestricted network before release.
- **`esbuild` GHSA-67mh-4wv8-2f99 (Medium, dev-server CORS):** present transitively via Vitest's Vite 5.4.21, dev-only. No dev-server command exists in the repo. Do not add one without upgrading the toolchain.
- **Rate-limit coverage and tests are incomplete.** Current call sites limit inbox creation (10/hour), message/inbox search (30/min), and selected administrator callbacks (60/min: approve/disable/remove, domain toggle, outbox retry). Onboarding, `/refresh`, text-input flows, and other administrative state changes are not currently rate-limited; `text_input` is defined in `src/services/rateLimit.ts` but has no call site. There is no dedicated test for the rate-limit implementation (fail-open path, window boundaries, or concurrent increments). Treat this as abuse mitigation, not comprehensive throttling; expand coverage and add tests before relying on it against sustained abuse.
- **Live verification pending:** webhook registration, Email Routing rule, production D1 state, secret sync, and real-message behavior are all unverified and owner-gated.
- **Vitest 2.1.0** has published advisories for its UI/Browser Mode paths (not used here; tests run headless via `vitest run`). Upgrading Vitest is a major-version toolchain change; deferred with this justification.
- **No formal threat-model review of Telegram Rich Message rendering** beyond escaping tests: dynamic values are escaped at `Screen` construction (`esc`/`b`/`code`/`pre`), and email content passes through `sanitizeHtml` before display. A second reviewer should re-check `src/telegram/screens.ts` before handling adversarial HTML mail at scale.
