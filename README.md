# TempMail-CFW

**Telegram-first disposable email on Cloudflare Workers.**

TempMail-CFW is being rebuilt into a private Telegram-native temporary email service. Approved users manage disposable inboxes and read mail in a Telegram bot. One administrator has a separate interactive dashboard in the same bot.

**فارسی:** [راهنمای فارسی](docs/README.fa.md)

## Product direction
- Telegram bot is the only end-user interface.
- Separate user and administrator dashboards using Telegram Rich Messages.
- Cloudflare Email Routing receives mail; Cloudflare Workers runs the service.
- D1 stores users, inboxes, messages, temporary attachment bytes, delivery state and settings.
- No standalone web panel, Mini App, public REST product API, R2, outbound SMTP or public registration.
- One fixed administrator; approved users only.

## Current status
The current main branch still contains the previous React panel and REST implementation. This README describes the target architecture, not already-shipped Telegram functionality. Follow [the roadmap](docs/ROADMAP.md) and [agent contract](AGENTS.md).

## Planned capabilities
- Random/custom addresses and multiple domains.
- Per-user ownership, quotas and configurable expiry.
- Immediate notifications and manual refresh.
- Rich message views, OTP extraction, navigation and copy actions.
- Small attachment delivery via temporary D1 BLOB storage.
- Separate admin dashboard for users, limits, domains, settings and service status.
- Persian/English localization.
- Reliable retries, deduplication and bounded cleanup.

## Deployment
Production Worker name: email. Runtime changes pushed to main are tested and deployed automatically by GitHub Actions. Documentation-only commits do not trigger deployment. See [Deployment](docs/DEPLOYMENT.md).

## Documentation
[Product](PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Telegram Bot](docs/TELEGRAM-BOT.md) · [D1 Schema](docs/D1-SCHEMA.md) · [Security](docs/SECURITY.md) · [Development](docs/DEVELOPMENT.md) · [Deployment](docs/DEPLOYMENT.md)

MIT — MHDLabs
