# Manual Cloudflare installation

This guide installs a published TempMail-CFW Worker bundle into your own Cloudflare account. It does not use MHDLabs' production Worker or database.

## What you need

- A Cloudflare account with Workers and D1 access.
- A domain added to Cloudflare and enabled for Email Routing.
- A Telegram bot created with BotFather.
- Node.js 22+ and npm (for the Wrangler migration command).
- The GitHub Release assets: `worker.js`, `tempmail-cfw-deployment.zip` and `SHA256SUMS`.

## 1. Download and verify

Download the assets from the project's [GitHub Releases](https://github.com/MHDLabs/TempMail-CFW/releases). Verify checksums where your platform provides `sha256sum`:

```sh
sha256sum -c SHA256SUMS
```

Extract `tempmail-cfw-deployment.zip`. It contains `worker.js`, the numbered SQL migrations, this guide and `wrangler.install.toml`.

## 2. Create a D1 database

In Cloudflare Dashboard, open **Workers & Pages → D1 SQL Database** and create a database named `tempmail-cfw`. Copy its UUID from the database overview.

Edit `wrangler.install.toml` and replace the all-zero `database_id` with your own D1 UUID. Then authenticate Wrangler and apply migrations in order:

```sh
npx wrangler@3.114.17 login
npx wrangler@3.114.17 d1 migrations apply tempmail-cfw --remote --config wrangler.install.toml
```

Review the migration list and confirm 0001–0005 are recorded. Wrangler maintains the `d1_migrations` ledger; do not apply these SQL files manually through the Console if you intend to use Wrangler migration tracking later. Stop if any migration fails; do not skip or reorder migrations.

## 3. Create the Worker and binding

1. Open **Workers & Pages → Create application → Create Worker**.
2. Give it a name, for example `tempmail-cfw`.
3. In the Worker's compatibility settings, set compatibility date to `2026-09-10` and enable the `nodejs_compat` flag. The Dashboard wording may vary.
4. Open the Worker editor (**Edit code**).
5. Replace the starter script with the complete contents of `worker.js`.
6. Add a D1 binding under **Settings → Bindings**:
   - Variable name: `DB`
   - D1 database: the database created in step 2.
7. Save and deploy.

The bundle does not create bindings automatically. The binding name must be exactly `DB`. The install config is only for migration tracking; do not use it to deploy the Worker from Wrangler unless you have completed all dashboard settings below.

## 4. Configure Worker variables and secrets

Add these non-secret variables under **Settings → Variables and Secrets** (adjust the domain and limits as needed):

| Variable | Example |
|---|---|
| `EMAIL_DOMAINS` | `mail.example.com` |
| `INBOX_TTL_SECONDS` | `86400` |
| `MIN_LIFETIME_SECONDS` | `300` |
| `MAX_LIFETIME_SECONDS` | `604800` |
| `MAX_ACTIVE_INBOXES` | `5` |
| `MAX_MESSAGES_PER_INBOX` | `50` |
| `MAX_MESSAGE_SIZE_BYTES` | `1048576` |
| `MAX_BODY_CHARS` | `200000` |
| `MAX_NAME_LENGTH` | `32` |
| `MAX_ATTACHMENT_SIZE_BYTES` | `524288` |
| `MAX_ATTACHMENTS_TOTAL_BYTES` | `786432` |
| `MAX_PENDING_ATTACHMENT_BYTES` | `20971520` |
| `MAX_DELIVERY_ATTEMPTS` | `5` |

Add the following as **encrypted secrets**, never as plain variables:

- `TELEGRAM_BOT_TOKEN`: token from BotFather.
- `TELEGRAM_ADMIN_ID`: numeric Telegram user ID of the one administrator.
- `TELEGRAM_WEBHOOK_SECRET`: a random high-entropy value (1–256 characters, using Telegram's supported characters).

Do not reuse MHDLabs' credentials or copy secrets from screenshots, logs or repository files.

## 5. Configure Email Routing

In Cloudflare Email Routing, enable the domain and create a catch-all or custom-address rule that sends mail to the Worker you created. The destination must be your Worker, not MHDLabs' `email` Worker.

The domain's DNS and Email Routing setup must be complete before expecting inbound messages.

## 6. Configure the Telegram webhook

Your webhook endpoint is:

`https://<your-worker-name>.<your-workers-subdomain>.workers.dev/telegram`

If you use a custom domain, use its HTTPS Worker route instead. Register the webhook with Telegram's `setWebhook` method and provide the same `TELEGRAM_WEBHOOK_SECRET` value as `secret_token`. Allowed updates should include `message` and `callback_query`.

Open the bot and send `/start`. The administrator account is bootstrapped from `TELEGRAM_ADMIN_ID`; other users remain pending until approved.

## 7. Configure the Cron Trigger

The Worker needs the five-minute Cron Trigger for outbox retries and cleanup. Add `*/5 * * * *` under **Settings → Triggers → Cron Triggers**.

## 8. Verify

- `GET https://<your-worker>/health` returns a minimal healthy response.
- `/start` receives a response from the bot.
- Approve a test user and create an inbox.
- Send a test message to that address and confirm it arrives in Telegram.
- Confirm attachment bytes are removed after successful Telegram delivery.

## Important notes

- A single-file Worker bundle is not a full infrastructure backup. D1 data, secrets, bindings, Cron and Email Routing are separate resources.
- The manual Dashboard editor flow requires you to create the D1 database and apply migrations yourself.
- Do not point a test installation at a production database.
- Delivery is at-least-once. In a narrow crash window, Telegram may receive a duplicate notification.
- Keep your own copy of migration history and back up D1 before destructive changes.

*Built with care by MHDLabs.*