# Deployment and installation

TempMail-CFW supports two independent installation paths. Choose one; they are not interchangeable.

## Deployment paths

| Path | What it does | Best for |
|---|---|---|
| Deploy to Cloudflare button | Clones this public GitHub repository into your GitHub account, provisions supported resources and deploys through Cloudflare Workers Builds. | A source-based deployment you can maintain from your own repository. |
| GitHub Release `worker.js` | Downloads the compiled single-file Worker source for the Cloudflare Dashboard editor. | Manual installation without connecting a Git repository to Workers Builds. |

Neither path supplies Telegram credentials, your domain, Email Routing configuration or an existing D1 dataset.

## Deploy to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/MHDLabs/TempMail-CFW)

The button requires this repository to remain public. Cloudflare clones the repository into your GitHub account and uses Workers Builds to build and deploy it. The portable `wrangler.toml` deliberately contains no MHDLabs account ID or production D1 identifier. Its D1 binding contains an all-zero placeholder `database_id`; Cloudflare replaces that placeholder with a newly provisioned D1 ID in the clone.

Workers Builds detects the repository's `build` and `deploy` scripts. Keep the detected deploy command as `npm run deploy`: it applies D1 migrations through the `DB` binding before running `wrangler deploy`. Replacing it with a bare `wrangler deploy` skips the migration step.

After the initial deployment:

1. Open the Worker in Cloudflare Dashboard.
2. Add the three Telegram secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_ID`, `TELEGRAM_WEBHOOK_SECRET`.
3. Set `EMAIL_DOMAINS` to a domain you control and configure the domain in Cloudflare Email Routing.
4. Confirm the D1 binding is named `DB` and that the migrations have been applied.
5. Confirm the D1 migrations were applied by the `npm run deploy` command (the repository's deploy script runs `wrangler d1 migrations apply DB --remote` before `wrangler deploy`).
6. Confirm the Cron Trigger is `*/5 * * * *`.
7. Register the Telegram webhook at `https://<worker>.<workers-subdomain>.workers.dev/telegram` using the same webhook secret.

Cloudflare's Deploy button does not create a Telegram bot, set Telegram secrets or configure your Email Routing domain. Check the Cloudflare build output and D1 migration state before testing.

The production deployment workflow in this repository is restricted to `MHDLabs/TempMail-CFW`; a clone will not run MHDLabs' secret-bearing production deploy or diagnostics jobs.

## Manual installation from a Release

1. Open [GitHub Releases](https://github.com/MHDLabs/TempMail-CFW/releases).
2. Download `worker.js`, `tempmail-cfw-deployment.zip` and `SHA256SUMS`.
3. Verify checksums.
4. Follow [Manual Cloudflare installation](INSTALL-CLOUDFLARE.md).

The bundle is produced with Wrangler's dry-run bundler and contains the Worker code, not your infrastructure or credentials. The ZIP also includes all SQL migrations, a manual-install Wrangler config template and the installation guide. Manual installation requires a D1 database, the `DB` binding, secrets, variables, Cron and Email Routing to be configured separately.

## MHDLabs production deployment

The canonical MHDLabs production target remains:

- Repository: `MHDLabs/TempMail-CFW`
- Branch: `main`
- Worker: `email`
- Production config: `wrangler.production.toml`
- Workflow: `.github/workflows/deploy.yml`

The production configuration contains the existing account and D1 identifiers. It is used only by the owner repository's GitHub Actions workflow. Do not copy it into a personal fork or use it as a generic installation template.

### GitHub Actions secrets

Configure these under **Settings → Secrets and variables → Actions** in the canonical repository:

| Secret | Purpose |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API Token for Worker deployment, secrets and D1 migrations |
| `TELEGRAM_BOT_TOKEN` | Telegram Bot API token |
| `TELEGRAM_ADMIN_ID` | Numeric administrator Telegram ID |
| `TELEGRAM_WEBHOOK_SECRET` | High-entropy Telegram webhook secret |

Use a narrowly scoped API Token, not the Global API Key. It needs only the permissions required for Worker scripts/secrets, Workers subdomain metadata and the target D1 database. Never print or commit secret values.

### Automatic production workflow

Runtime changes pushed to `main` trigger the production workflow when one of these paths changes:

- `src/**`, `migrations/**`
- `package.json`, `package-lock.json`, `tsconfig.json`
- `wrangler.production.toml`, `.github/workflows/deploy.yml`

The workflow runs typecheck, tests, format check and a Wrangler dry-run against the production config; validates the four Actions secrets; reconciles the known pre-existing 0002 migration ledger only after verifying the expected columns; applies pending D1 migrations; deploys the existing Worker `email`; then registers and verifies the Telegram webhook.

Documentation-only commits do not deploy the Worker. A failed later step does not roll back a migration or deployment that already succeeded, so inspect each stage in Actions.

### Secret synchronization

The `workflow_dispatch` action `sync-secrets` updates the three Telegram Worker secrets without deploying application code or applying migrations. A GitHub secret change alone does not rotate the value stored in Cloudflare; run this action after rotating one.

### Email Routing

The receiving domain must be configured in Cloudflare Email Routing and directed to Worker `email`. This setting is not created by the GitHub Actions workflow. Verify the dashboard rule and DNS before expecting inbound mail.

## Verification boundaries

A successful Wrangler deployment proves that Cloudflare accepted the Worker deployment. It does not by itself prove that Email Routing, Telegram credentials, user approval or end-to-end delivery work. Test `/health`, `/start` and a real inbound message only with the account owner's approval.

*Built with care by MHDLabs.*