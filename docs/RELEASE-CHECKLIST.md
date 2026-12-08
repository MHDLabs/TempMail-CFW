# Production release checklist

## Repository and code
- [ ] Roadmap acceptance criteria are met.
- [ ] npm run typecheck, npm test and npm run format:check pass.
- [ ] Worker dry-run/build succeeds.
- [ ] Legacy web build is removed from CI only after SPA removal.
- [ ] No secrets/local environment files are committed.
- [ ] Documentation matches implementation.

## D1 and data
- [ ] Production schema and migration history inspected.
- [ ] New migrations are forward-only; no historical migration edited.
- [ ] Migration order is compatible with deployed code.
- [ ] Ownership, expiry, deduplication and cleanup tests pass.
- [ ] Backup/rollback plan exists for destructive migrations.

## Telegram
- [ ] Webhook secret verification and update deduplication tested.
- [ ] Admin ID fixed by Worker secret.
- [ ] User/admin dashboards are separate.
- [ ] Rich Message fallback works.
- [ ] Persian RTL and English localization verified.
- [ ] Callback authorization tested.
- [ ] No real-user tests without owner approval.

## Email and attachments
- [ ] Email Routing points to Worker email.
- [ ] MIME parsing bounded; transient D1 errors handled correctly.
- [ ] Attachment limits enforced before BLOB storage.
- [ ] Successful Telegram uploads delete raw BLOBs.
- [ ] Retry exhaustion and TTL cleanup work.
- [ ] No R2 or outbound SMTP dependency remains.

## GitHub Actions and Cloudflare
- [ ] CLOUDFLARE_API_TOKEN secret exists and is narrowly scoped.
- [ ] TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_ID and TELEGRAM_WEBHOOK_SECRET exist.
- [ ] Account ID remains in wrangler.toml; no account-ID secret required.
- [ ] Workflow targets existing Worker email.
- [ ] D1 migrations run before Worker deployment.
- [ ] Deployments serialized; latest main deployment succeeded.

## Evidence
- [ ] Workflow URL and commit SHA recorded.
- [ ] Wrangler accepted Worker deployment.
- [ ] Webhook configuration verified only with owner approval.
- [ ] Real inbound mail/Telegram test performed only with owner approval.
- [ ] Unverified behavior explicitly listed.
