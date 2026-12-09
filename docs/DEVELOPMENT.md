# Development guide

## Before coding

Read `AGENTS.md`, `PRODUCT.md`, `docs/DECISIONS.md`, architecture, Telegram, D1, security, roadmap and deployment documents. Keep implementation, migrations, tests and documentation synchronized.

## Local setup

Requirements: Node.js 22+, npm. Automated tests use an in-memory D1 double and a fake Telegram API; they do not need a real bot or mailbox.

```sh
npm ci --legacy-peer-deps
npm run typecheck
npm test
npm run format:check
npm run check
npm run build
```

`npm run build` runs Wrangler's dry-run bundler using `wrangler.build.toml` and writes output to `dist/`. This build-only config contains a dummy D1 UUID and must never be deployed. It does not deploy. The Release workflow uses the same build-only config to produce the single-file `worker.js` artifact.

For local Worker development, use `wrangler dev`. Add local-only values to `.dev.vars`; never commit it. `npm run deploy` applies remote D1 migrations through the `DB` binding before deploying, so only run it against a database you intend to update.

## Configuration files

- `wrangler.toml`: portable defaults for independent deployments and Cloudflare Deploy to Cloudflare; it uses an all-zero D1 ID placeholder that Cloudflare replaces during provisioning.
- `wrangler.production.toml`: MHDLabs production account/database and Worker name. Used only by the canonical repository's production Actions workflow.
- Never copy the production account/database IDs into a generic template, release asset or fork.
- Production deploy commands must pass `--config wrangler.production.toml`.

## Testing strategy

- `tests/helpers/fakeDb.ts`: in-memory D1 double for repository SQL semantics.
- `tests/helpers/fakeTelegram.ts`: records Bot API calls and simulates retryable/permanent failures.
- `tests/helpers/seed.ts`: approved/disabled users, domains, inboxes and settings.
- `tests/migration.test.ts`: applies numbered migrations to a disposable SQLite database.
- Coverage includes ownership, quotas, expiry, dedupe, webhook auth, callbacks, Rich Message fallback, MIME parsing, outbox leases/retries, attachment lifecycle and cleanup.

Tests are mocked/fake by construction. They are not live Telegram, production D1, Email Routing or destructive tests.

## Security and privacy

Never commit `.dev.vars`, `.env`, Telegram credentials, Cloudflare API tokens, production database identifiers in portable configs, or local database state. Do not log bot tokens, webhook secrets, full email bodies or attachment bytes.

Keep `postal-mime` at or above 4.2.1 unless a reviewed owner decision explicitly changes the dependency.

## Release workflow

A pushed tag matching `v*` runs `.github/workflows/release.yml`. It checks the tagged source, bundles with Wrangler, and creates a GitHub Release containing `worker.js`, a deployment ZIP with migrations and the install guide, and SHA-256 checksums. A normal push to `main` does not create a tag or Release.

Do not create a test tag or publish a Release without explicit owner approval.

## Phase completion

A phase is complete only when its acceptance criteria are met, relevant checks actually ran and a Persian report lists changed files, evidence and residual risks. Never claim CI or production verification without evidence from the actual workflow run.

*Built with care by MHDLabs.*