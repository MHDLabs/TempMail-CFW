# TempMail-CFW

**Telegram-first disposable email on Cloudflare Workers.**

TempMail-CFW is a private Telegram-native temporary email service. Approved users manage disposable inboxes and read mail in a Telegram bot. One administrator has a separate interactive dashboard in the same bot.

**فارسی:** [راهنمای فارسی](docs/README.fa.md)

## Product direction
- Telegram bot is the only end-user interface.
- Separate user and administrator dashboards using Telegram Rich Messages (verified `html` mode, with a standard `sendMessage` + inline keyboard fallback).
- Cloudflare Email Routing receives mail; Cloudflare Workers runs the service.
- D1 stores users, inboxes, messages, temporary attachment bytes, delivery state and settings. D1 is the only application store: no KV, no R2, no Durable Objects, no Queues.
- No standalone web panel, Mini App, public REST product API, outbound SMTP or public registration.
- One fixed administrator (`TELEGRAM_ADMIN_ID`); approved users only.

## Current status (2026-12-08)
The Telegram-first implementation is complete in source on `main` (v0.2.0): webhook + Rich Message dashboards, user/admin flows, email ingestion with the D1 outbox, attachment delivery, bounded cleanup, and 148 automated tests passing locally (typecheck, format check and Wrangler dry-run also pass). The legacy React panel, REST routes, KV/AI bindings and static assets were removed.

Production deployment and remote migration application are **not** verified: they happen only through GitHub Actions after a push to `main`, and no live Telegram/Email Routing test has been run (owner approval required). See [the roadmap](docs/ROADMAP.md) for exactly what is verified and what remains open.

## Capabilities
- Random (16 hex chars, CSPRNG) / custom addresses, globally unique, with collision alternatives; multiple domains (active domains only).
- Per-user ownership, quotas (default 5 active inboxes/user, per-user overrides) and configurable expiry (default 24 h, 5 min–7 days).
- Immediate notifications via a durable D1 outbox (leases, bounded exponential backoff + jitter, `retry_after` respected) and manual refresh/resend.
- Rich message views, OTP extraction, navigation, search and copy actions.
- Small attachment delivery via temporary D1 BLOB storage (512 KiB/file, 768 KiB/email, 20 MiB pending quota); raw bytes deleted after successful Telegram upload, `file_id` kept for resend.
- Separate admin dashboard for users, limits, domains, settings, delivery queue and service status.
- Persian/English localization, persisted per user, RTL for Persian.
- Deduplication of Telegram updates and inbound mail; bounded, idempotent cleanup.

## Deployment
Production Worker name: `email`. Runtime changes pushed to `main` are tested and deployed automatically by GitHub Actions (typecheck, tests, format check, Wrangler dry-run, secret validation, remote D1 migrations, deploy). Documentation-only commits do not trigger deployment. See [Deployment](docs/DEPLOYMENT.md).

## HTTP surface
Only two routes exist: `POST /telegram` (webhook, secret-token verified) and `GET /health` (liveness probe, no sensitive data). Everything else returns 404.

## Documentation
[Product](PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Telegram Bot](docs/TELEGRAM-BOT.md) · [D1 Schema](docs/D1-SCHEMA.md) · [Security](docs/SECURITY.md) · [Security audit](docs/SECURITY-AUDIT.md) · [Development](docs/DEVELOPMENT.md) · [Deployment](docs/DEPLOYMENT.md) · [Decisions](docs/DECISIONS.md)

MIT — MHDLabs
