# Changelog

## 0.2.0 — Telegram-first implementation and production hardening (2026-12-09)

### Implemented
- Telegram-only interface: webhook with secret-token verification, update deduplication, private-chat-only handling and typed Bot API transport.
- Separate user and administrator dashboards with Rich Message rendering, RTL Persian, inline actions and standard message fallback.
- User onboarding, inbox creation/management, search, OTP display, message navigation and attachment delivery.
- Admin controls for users, per-user limits, domains, global settings, delivery queue and service statistics.
- Bounded MIME parsing, HTML sanitization, Message-ID/fingerprint deduplication and durable D1 outbox.
- Lease-based delivery retries, lease-token fencing, bounded cleanup and temporary D1 attachment storage.
- Legacy React panel, REST routes, panel-password/session auth, KV/AI bindings and static assets removed. HTTP surface is now only `POST /telegram` and `GET /health`.
- `postal-mime` upgraded to 4.2.1 to address the documented parser advisories.
- Migrations 0001–0005 retained as forward-only history.

### Verification status
- CI run [#48253498249](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498249): 165 tests, typecheck, format check and Wrangler dry-run passed.
- Production deployment and D1 migration application passed in [run #48253498174](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498174).
- The production workflow was verified again after configuration separation in [run #48264267137](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48264267137). Runtime source remained unchanged.
- Telegram webhook registration was verified in the same deployment run.
- Not verified: end-user interaction, live Email Routing delivery, unrestricted `npm audit` and load testing. These remain separate operational checks.

## Unreleased — Cloudflare deployment and release preparation

- Split the portable Wrangler configuration from the MHDLabs production Worker/D1 configuration.
- Added the official Cloudflare Deploy button for source-based installation from the public repository.
- Added a tag-triggered GitHub Actions workflow that builds `worker.js`, a deployment ZIP with SQL migrations, a manual-install Wrangler config and the manual installation guide, and SHA-256 checksums.
- Added Persian and English README deployment instructions and a manual Cloudflare Dashboard installation guide.
- Restricted production deployment and live diagnostics workflows to the canonical MHDLabs repository.
- No version tag or GitHub Release has been created yet.

## Unreleased — Telegram-first transition (historical)

- Replaced web/API-first product description with Telegram-first requirements.
- Defined separate user and administrator dashboards in the same Telegram bot.
- Set Cloudflare Worker `email` as the existing production target.
- Defined D1-only application storage and temporary attachment BLOB lifecycle.
- Excluded standalone web panel, Mini App, public REST API, R2 and outbound SMTP.
