# Development guide

## Before coding
Read AGENTS.md, PRODUCT.md, docs/DECISIONS.md and the relevant phase documents. The Telegram-first implementation is in place; keep docs, schema, tests and implementation synchronized.

## Local setup
Requirements: Node.js 22+ (postal-mime 4.x requires Node 20+), npm, a Cloudflare account for local Worker development. No Telegram bot or real mailbox is needed for the automated tests: they use an in-memory D1 double and a fake Telegram API.

Commands:
    npm ci
    npm run typecheck
    npm test
    npm run format:check
    npm run check        # format + typecheck + tests
    npm run build        # Wrangler dry-run build (no deploy)
    npm run dev          # wrangler dev (local Worker; needs .dev.vars for Telegram secrets — never commit it)

Never commit `.dev.vars`, `.env`, tokens or local database state. Never run `wrangler deploy` manually: production deploys only through GitHub Actions from `main`.

## Module boundaries (as implemented)
- `src/index.ts` — fetch/email/scheduled entry points only.
- `src/config.ts` — settings precedence and config validation.
- `src/repositories/` — parameterized D1 access, one module per aggregate.
- `src/services/` — inbox lifecycle, email ingestion, delivery/outbox, cleanup, rate limiting, OTP.
- `src/telegram/` — Bot API transport, Rich renderer, presenter/fallback, callback registry, screens, handler.
- `src/email/` — MIME parsing, sanitization, attachment validation.
- `src/i18n/` — fa/en dictionaries and formatting.
- `src/utils/`, `src/security/`, `src/types/` — validation/errors/logging, CSPRNG, env/row types.

Keep boundaries meaningful; avoid pass-through layers. Domain services must stay independent of Telegram transport.

## Testing strategy
- `tests/helpers/fakeDb.ts` — an in-memory D1 double implementing the SQL shapes the repositories emit (constraints, leases, pagination, aggregates, batch rollback). Service/handler tests run against real SQL semantics, not mocked repositories.
- `tests/helpers/fakeTelegram.ts` — records Telegram calls; can be scripted to throw per method (429/permanent/edit failures).
- `tests/helpers/seed.ts` — approved/disabled users, domains, inboxes, settings rows.
- `tests/migration.test.ts` — applies migrations 0001–0003 in order to a disposable in-memory SQLite DB (via a plain-Node helper, since Vite cannot resolve `node:sqlite`) and probes the partial unique indexes.
- Coverage areas: address generation, validation, expiry, quotas and overrides; D1 constraints, ownership, dedupe; webhook secret + duplicate updates; callback ownership/expiry/admin-kind; Rich payloads + fallback; MIME fixtures; outbox leases/retries/429/permanent failures; attachment BLOB lifecycle and crash window; cleanup idempotency; migrations.
- Tests are labelled by construction: everything here is mocked/fake — no real Telegram messages, no production D1, no destructive tests. Never test against real Telegram users or production mailboxes without explicit owner approval.

## Baseline state (2026-12-08)
- The three historical baseline type errors are gone (legacy token API removed with the old implementation).
- `npm audit` is blocked in this sandbox (registry 403 `policy_denied`) — see docs/SECURITY-AUDIT.md. `postal-mime` was upgraded to 4.2.1 for two published CVEs; do not downgrade it.
- Local checks on 2026-12-08: typecheck clean, 148/148 tests pass, format clean, Wrangler dry-run builds (D1-only bindings).

## Errors
Classify validation/permanent input, authorization, not-found/expired, transient network/API, rate limit, D1/storage and permanent Telegram delivery errors. Return localized user-safe messages; keep diagnostics free of secrets and raw email content.

## Code quality
Strict TypeScript, parameterized SQL, no broad `any` at trust boundaries, bounded reads, no silent data-changing fallbacks, minimal dependencies and tests for security-sensitive branches. Run `npm run check` before pushing.

## Phase completion
A phase is complete only when ROADMAP.md acceptance criteria are met, relevant tests actually ran, and a Persian report lists files, evidence and residual risks. Never claim CI/production verification without evidence from the actual workflow run.
