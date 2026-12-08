# Development guide

## Before coding
Read AGENTS.md, PRODUCT.md, docs/DECISIONS.md and the relevant phase documents. The current source tree is not the final product design; audit before reusing or deleting legacy modules.

## Local setup
Requirements: Node.js 22 LTS (or supported by locked Wrangler), npm, Cloudflare account for local Worker development, local D1 for tests, and a Telegram bot only for adapter testing.

Current commands:
    npm ci --legacy-peer-deps
    npm run typecheck
    npm test
    npm run format:check
    npm run build
    npm run dev

The web/ workspace still exists in the legacy repository. Remove its checks only when the SPA is intentionally removed. Never commit .dev.vars, .env, tokens or local database state.

## Current baseline blockers (2026-12-08)

The latest observed GitHub Actions CI run failed before tests because the existing main branch does not typecheck:

- src/services/inboxService.ts:84 — returned CreateInboxResult is missing required local_part.
- tests/inboxService.test.ts:55 — imports extractBearer, which is not exported by inboxService.
- tests/inboxService.test.ts:66 — supplies maxAttachmentSizeBytes, which is not part of AppConfig.

The same install reported 14 npm audit findings (3 moderate, 9 high, 2 critical). Review these findings; do not run npm audit fix --force blindly.

CI run: https://github.com/MHDLabs/TempMail-CFW/actions/runs/48129381010

The production deploy workflow runs typecheck first, so runtime deployments remain blocked until the baseline type errors are fixed. This is a Phase 0/Muse task, not a documentation-only fix.

## Suggested module boundaries
- domain/: pure domain rules and validation
- repositories/: D1 persistence
- services/: user, inbox, message, email, attachment, outbox and admin use cases
- telegram/: webhook, Bot API client, update/callback routers and renderers
- email/: MIME parsing, sanitization and recipient handling
- jobs/: Cron tasks, retry and cleanup
- types/: Worker environment and shared types

Keep boundaries meaningful; avoid pass-through layers.

## Testing strategy
- Unit tests for address generation, validation, expiry, quotas and settings.
- D1 integration tests for constraints, ownership, deduplication and migrations.
- Telegram adapter tests with mocked Bot API.
- Webhook tests for secret validation and duplicate update IDs.
- Callback tests for actor identity, stale state and ownership.
- MIME fixture tests for malformed/oversized messages.
- Outbox tests for leases, retries, 429 and permanent failures.
- Attachment tests for BLOB cleanup and send-success/crash window.
- Cron tests for bounded/idempotent cleanup.

Never test against real Telegram users or production mailboxes without explicit owner approval.

## Errors
Classify validation/permanent input, authorization, not-found/expired, transient network/API, rate limit, D1/storage and permanent Telegram delivery errors. Return localized user-safe messages; keep diagnostics free of secrets and raw email content.

## Code quality
Strict TypeScript, parameterized SQL, no broad any at trust boundaries, bounded reads, no silent data-changing fallbacks, minimal dependencies and tests for security-sensitive branches.

## Phase completion
A phase is complete only when ROADMAP.md acceptance criteria are met, relevant tests actually ran, and a Persian report lists files, evidence and residual risks.
