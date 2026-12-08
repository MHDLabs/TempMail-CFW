# Security — TempMail-CFW

## Threat model
The service processes untrusted inbound email and private Telegram identity data. Main risks: cross-user access, admin escalation, forged/replayed webhooks, callback replay, unsafe HTML, MIME resource exhaustion, attachment abuse, duplicate/lost notifications, leaked credentials and data remaining after expiry.

## Trust boundaries
1. External sender: untrusted email, headers, MIME and attachments.
2. Telegram webhook: trusted only after secret-header validation.
3. Telegram user: identity comes from update fields; authorization still depends on D1 status and ownership.
4. Administrator: only configured TELEGRAM_ADMIN_ID.
5. Cloudflare runtime: Worker, D1 and Email Routing.
6. GitHub Actions: trusted deployment path holding credentials.

## Telegram security
- Configure webhook with high-entropy secret_token.
- Verify X-Telegram-Bot-Api-Secret-Token; reject missing/incorrect values.
- Store bot token and webhook secret only as Worker secrets.
- Use update_id deduplication.
- Treat callback data as attacker-controlled.
- Check actor, role, ownership, current status and expiry on every callback.
- Admin ID must match configured secret exactly.
- Never add a user-facing admin promotion command.
- Restrict initial operation to private chats.
- Validate text, local parts, domains, TTL and search inputs.

## Inbox ownership
- Telegram user ID is canonical actor identity.
- Every inbox/message/attachment query must enforce ownership.
- Hidden buttons never replace authorization.
- Disabled users cannot create/read or receive notifications.
- Expired inboxes are inaccessible immediately, before Cron cleanup.
- Custom addresses are globally unique.
- Generate random local parts with a cryptographically secure source.

## Email and MIME safety
- Treat all sender-controlled fields as untrusted.
- Bound raw size, parser memory and processing time.
- Sanitize HTML; never execute scripts, forms, remote content or unsafe URL schemes.
- Prefer plain text in Telegram.
- Never embed untrusted email HTML as trusted Rich Message markup.
- Normalize filenames; never use them as paths.
- Verify MIME/bytes as well as filename extension.
- Suspicious executables get a warning and are never executed.
- OTP extraction is heuristic, not proof of authenticity.

## Attachments
- Enforce per-file, per-message and global pending-BLOB quotas before storing bytes.
- Proposed starting limits: 512 KiB per file, 768 KiB per email, 20 MiB pending BLOBs.
- Proposed TTL: 24 hours; retry limit: 5.
- Keep BLOBs only while upload is pending/retryable.
- After upload, store file_id and delete raw bytes.
- No public file URLs. Manual resend uses file_id when available.

## Database and state
- Use prepared D1 statements and database constraints.
- Make inbox creation/message persistence atomic where possible.
- Use outbox leases.
- Make cleanup bounded and idempotent.
- Validate JSON state loaded from D1.
- Never store credentials in settings.
- Never rewrite applied migrations.

## Abuse controls
Rate-limit onboarding, inbox creation, refresh/search and admin operations. Apply per-user quotas, bound result counts, respect Telegram retry_after and use bounded backoff. Do not retry permanent errors indefinitely.

## Logging and privacy
Never log bot token, webhook secret, Cloudflare token, full email bodies, raw MIME, attachment bytes or sensitive callback state. Log safe request/update IDs, internal record IDs, status codes, durations and error categories only.

## Deployment security
GitHub Actions secrets: CLOUDFLARE_API_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_ID, TELEGRAM_WEBHOOK_SECRET.

The existing Cloudflare account ID remains in wrangler.toml. Scope the API Token to the relevant account and minimum Workers Script/secret and D1 migration permissions. Never use a Global API Key. Production deploy runs only from main.

## Incident response
If a credential is exposed: rotate it at source, update its GitHub Actions secret, run a controlled deployment to synchronize the Worker secret, review Actions/Cloudflare activity, and never paste the compromised value into a commit or issue.
