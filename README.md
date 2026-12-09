# TempMail-CFW

**Private Telegram-first disposable email, powered by Cloudflare Workers.**

TempMail-CFW lets approved users create temporary inboxes and receive email directly inside a Telegram bot. A single administrator manages access, domains, limits and delivery from a separate dashboard in the same bot.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/MHDLabs/TempMail-CFW)

> The Deploy button creates a copy of this public repository in your GitHub account and uses Cloudflare Workers Builds. It is not the same as installing the prebuilt Release asset. You still need your own Telegram bot, domain/Email Routing configuration and secrets.

**فارسی:** [راهنمای فارسی](docs/README.fa.md)

## ✨ Features

- Random or custom inbox addresses across enabled domains.
- Private, approved-user access with one fixed administrator.
- Persian and English Telegram dashboards, including RTL support.
- New-mail notifications, inbox search, OTP extraction and message navigation.
- Small attachment delivery through Telegram, with temporary D1 storage.
- Durable notification outbox, bounded retries, deduplication and scheduled cleanup.
- Cloudflare D1 as the only application database.

## Architecture

- **Cloudflare Workers:** application runtime and Telegram webhook.
- **Cloudflare Email Routing:** inbound email delivery.
- **Cloudflare D1:** users, inboxes, messages, settings, outbox and temporary attachment bytes.
- **Telegram Bot API:** the only user-facing interface.

There is no standalone web panel, Mini App, public product REST API, outbound SMTP, R2, KV, Durable Objects or external queue in the current v0.2.0 design. A separate web panel outside Telegram is planned as a post-release phase; it is not part of this release.

## Deployment options

### 1. Deploy to Cloudflare

Use the button above. Cloudflare clones the public repository into your GitHub account, provisions supported resources such as D1 from the Wrangler configuration, then builds and deploys the Worker through Workers Builds.

After deployment, configure your Telegram Worker secrets and Email Routing rule. See [Cloudflare deployment guide](docs/DEPLOYMENT.md).

### 2. Install a GitHub Release manually

Each version tag `v*` triggers a release build. The GitHub Release will contain:

- `worker.js`: the bundled single-file Worker source.
- `tempmail-cfw-deployment.zip`: Worker bundle, SQL migrations and manual installation guide.
- `SHA256SUMS`: checksums for the published assets.

Download the assets from [GitHub Releases](https://github.com/MHDLabs/TempMail-CFW/releases), then follow [Manual Cloudflare installation](docs/INSTALL-CLOUDFLARE.md).

The bundle is application code only. It does not contain credentials, create your Telegram bot, configure Email Routing or automatically create your D1 database.

## Current project status

- Version: **0.2.0**
- Production Worker: `email` (MHDLabs deployment)
- Runtime commit deployed and verified: `6c5cbe88ece98c35b249549dcfd76b9636780437`
- Latest source checks: 165 tests, typecheck, format check and Wrangler dry-run passed in [CI](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498249).
- Production deployment and Telegram webhook registration were verified in [Deploy run](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498174).
- The current documentation/release-preparation changes are not a new production deployment.

See [Roadmap](docs/ROADMAP.md) and [Release checklist](docs/RELEASE-CHECKLIST.md) for remaining verification items.

## Development

Requirements: Node.js 22+, npm.

```sh
npm ci --legacy-peer-deps
npm run check
npm run build
```

`npm run build` creates a Wrangler dry-run bundle in `dist/` using the build-only config; it does not deploy. See [Development](docs/DEVELOPMENT.md).

## Documentation

- [Product definition](PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Manual Cloudflare installation](docs/INSTALL-CLOUDFLARE.md)
- [Telegram bot](docs/TELEGRAM-BOT.md)
- [D1 schema and migrations](docs/D1-SCHEMA.md)
- [Security](docs/SECURITY.md) · [Security audit](docs/SECURITY-AUDIT.md)
- [Data retention](docs/DATA-RETENTION.md)
- [Development](docs/DEVELOPMENT.md)
- [Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md)

## License

MIT — MHDLabs

*Built with care by MHDLabs.*