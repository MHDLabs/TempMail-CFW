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
| CLOUDFLARE_API_TOKEN | Cloudflare API Token used by Wrangler and the Cloudflare Workers metadata API |
| TELEGRAM_BOT_TOKEN | Telegram Bot API token, synchronized to Worker secret |
| TELEGRAM_ADMIN_ID | Numeric Telegram administrator ID, synchronized to Worker secret |
| TELEGRAM_WEBHOOK_SECRET | High-entropy webhook secret, synchronized to Worker secret |

Do not create CLOUDFLARE_ACCOUNT_ID secret. The existing account ID is already in wrangler.toml.

Use an API Token, not the Global API Key. Scope it to the account that owns Worker email. Grant the permissions required to update Worker scripts/secrets, read the Workers subdomain metadata, and apply D1 migrations. This generally means Workers Scripts edit/read and D1 edit permissions scoped to the correct account/database. Do not grant unrelated account-wide permissions.

## Automatic deployment
The workflow runs on pushes to main when runtime paths change: src/**, migrations/**, package.json, package-lock.json, tsconfig.json, wrangler.toml, or .github/workflows/deploy.yml. Including the deployment workflow itself ensures a workflow fix can trigger a real deployment. Documentation-only commits do not deploy.

The workflow_dispatch form has an explicit action:
- deploy (default): runs checks, dry-run, remote D1 migrations, deploys Worker email, then configures/verifies the Telegram webhook.
- sync-secrets: provisions/rotates the three Telegram Worker secrets only. It does not deploy application code or apply migrations.

Deployment sequence:
1. Checkout main and install locked dependencies.
2. Run typecheck, tests and format check.
3. Run Wrangler dry-run to validate the Worker bundle.
4. Validate that all four deployment secrets exist (values are never printed).
5. Apply pending D1 migrations remotely.
6. Deploy with Wrangler using Worker name email.
7. Register/update the Telegram webhook with the configured secret and allowed updates, then verify the resulting webhook URL.

Any failed check, migration, deployment or webhook registration stops the job and is visible in the Actions logs. A failure in a later step does not roll back a migration or a Worker deployment that already succeeded; inspect each step's result.

## Worker secrets
The automatic deploy job validates that all three Telegram Actions secrets exist, but does not rewrite them on each code push. The separate sync-secrets action uses the compatible Wrangler secret put command. Each secret put creates and immediately deploys a Worker version. A manual setup/rotation run therefore makes three successive secret-only versions of the existing code; after the run, all three values are present.

After adding the four GitHub Actions secrets for the first time, choose sync-secrets once. Subsequent code deployments do not rewrite these values. Changing a GitHub secret alone does not update the Worker; run sync-secrets after rotating a secret.

## Telegram webhook
After a successful application deployment, the workflow configures the webhook automatically:
- If Telegram already has a valid HTTPS webhook URL ending in /telegram, that URL is preserved (including a custom domain).
- Otherwise, the workflow discovers the account's Workers subdomain and uses https://email.<account-subdomain>.workers.dev/telegram.
- For a custom endpoint or an account where workers.dev is disabled, use workflow_dispatch → deploy and provide the full HTTPS webhook URL ending in /telegram in the optional webhook_url input.
- The workflow uses TELEGRAM_WEBHOOK_SECRET and allowed_updates [message, callback_query]. It does not discard pending updates.
- The job verifies the URL returned by getWebhookInfo.

The Cloudflare API Token must be allowed to read Workers subdomain metadata if automatic workers.dev URL discovery is needed. The workflow never prints the bot token or webhook secret.

## Email Routing
The receiving domain must route to the Worker email in the Cloudflare dashboard (Email Routing → Routing rules → Catch-all / custom address → Send to Worker). This cannot be verified from the repository; confirm the rule exists and points at Worker email before expecting inbound mail.

## Account ID and Worker name
Keep the existing account ID and name = email in wrangler.toml. Only CLOUDFLARE_API_TOKEN is needed as Cloudflare authentication secret in GitHub Actions; Wrangler reads account ID from project config.

## D1 migrations
Never edit an applied migration. Add numbered, forward-only, backward-compatible migrations. The workflow runs:
    wrangler d1 migrations apply tempmail-cfw --remote
before deploying code. The API Token therefore needs D1 edit permission. Destructive migrations require owner approval and a backup/rollback plan.

## Verification
Inspect workflow result, migration step, Worker deployment step, webhook configuration step, Worker name and commit SHA. Wrangler success does not prove Email Routing or end-to-end user behavior. After deployment, test /start with the real bot and inspect Worker logs if it does not respond.

## Safety
Production deploys only from main. Pull requests/forks never receive production secrets. Do not use pull_request_target for secret-bearing deployment. Serialize deploys. Automated webhook setup configures delivery but does not send test messages to users.
