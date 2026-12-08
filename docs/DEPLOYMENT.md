# Production deployment — GitHub Actions

## Target
- Repository: MHDLabs/TempMail-CFW
- Branch: main
- Existing Worker: email
- Config: wrangler.toml
- Workflow: .github/workflows/deploy.yml

The workflow updates the existing Worker; it must not create or rename a Worker.

## GitHub Actions secrets
Open GitHub repository → Settings → Secrets and variables → Actions and add:

| Secret | Purpose |
|---|---|
| CLOUDFLARE_API_TOKEN | Cloudflare API Token used by Wrangler |
| TELEGRAM_BOT_TOKEN | Telegram Bot API token, synchronized to Worker secret |
| TELEGRAM_ADMIN_ID | Numeric Telegram administrator ID, synchronized to Worker secret |
| TELEGRAM_WEBHOOK_SECRET | High-entropy webhook secret, synchronized to Worker secret |

Do not create CLOUDFLARE_ACCOUNT_ID secret. The existing account ID is already in wrangler.toml.

Use an API Token, not the Global API Key. Scope it to the account that owns Worker email. Grant only the permissions required to update the Worker script/secrets and apply D1 migrations. This generally means Workers Scripts edit and D1 edit permissions scoped to the correct account/database. Do not grant unrelated account-wide permissions.

## Automatic deployment
The workflow runs on pushes to main when runtime paths change: src/**, migrations/**, package.json, package-lock.json, tsconfig.json or wrangler.toml. Changes to the workflow file alone do not trigger deployment; use workflow_dispatch to verify or run a deliberate secret rotation. Documentation-only commits do not deploy.

Sequence:
1. Checkout main.
2. Install locked dependencies (`npm ci`).
3. Run typecheck, tests and format check.
4. Run Wrangler dry-run to validate the Worker bundle.
5. Validate that all four deployment secrets exist (values never printed).
6. Apply pending D1 migrations remotely.
7. Deploy with Wrangler using Worker name email.

The workflow_dispatch event runs a separate secret-provisioning job only; it does not apply migrations or deploy application code.

Any failed check, migration or secret synchronization stops deployment.

## Worker secrets
The automatic deploy job validates that all three Telegram Actions secrets exist, but does not rewrite them on each code push. The separate sync-secrets job runs only through workflow_dispatch and does not run application tests, migrations or a code deployment.

The current lockfile pins Wrangler v3.114.17, so the workflow uses the compatible secret put command. Each secret put creates and immediately deploys a Worker version. A manual setup/rotation run therefore makes three successive secret-only versions of the existing code; after the run, all three values are present. After adding the four GitHub Actions secrets for the first time, run workflow_dispatch once to provision the Telegram Worker secrets before deploying Telegram-dependent code. Changing a GitHub secret alone does not update the Worker; run workflow_dispatch after setting or rotating a secret. Then register the webhook as described in docs/TELEGRAM-BOT.md (owner action).

## Webhook and Email Routing setup (owner actions, not automated)
- Email Routing: the receiving domain must route to the Worker `email` in the Cloudflare dashboard (Email Routing → Routing rules → Catch-all / custom address → Send to Worker). This cannot be verified from the repository; confirm the rule exists and points at Worker `email` before expecting inbound mail.
- Telegram webhook: `setWebhook` with `secret_token` and `allowed_updates=["message","callback_query"]` (see docs/TELEGRAM-BOT.md).
- Cron: the `*/5 * * * *` trigger in `wrangler.toml` is deployed with the Worker; confirm the trigger is enabled in the dashboard after the first deploy.

## Account ID and Worker name
Keep the existing account ID and name = email in wrangler.toml. Only CLOUDFLARE_API_TOKEN is needed as Cloudflare authentication secret in GitHub Actions; Wrangler reads account ID from project config.

## D1 migrations
Never edit an applied migration. Add numbered, forward-only, backward-compatible migrations. The workflow runs:
    wrangler d1 migrations apply tempmail-cfw --remote
before deploying code. The API Token therefore needs D1 edit permission. Destructive migrations require owner approval and a backup/rollback plan.

## Verification
Inspect workflow result, migration step, Worker deployment step, Worker name and commit SHA. Wrangler success does not prove webhook configuration, Email Routing or end-to-end user behavior.

## Safety
Production deploys only from main. Pull requests/forks never receive production secrets. Do not use pull_request_target for secret-bearing deployment. Serialize deploys. Do not run real Telegram tests or send messages without owner approval.
