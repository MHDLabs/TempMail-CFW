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
- Admin ID must match the configured `TELEGRAM_ADMIN_ID` exactly.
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
- Enforce a configured raw-message byte limit before MIME parsing and cap stored body/attachment output. There is no separate application-level MIME parser CPU timeout or independent parser-memory budget; the raw-message limit is the primary input bound, with execution also subject to Cloudflare runtime limits.
- Sanitize HTML; never execute scripts, forms, remote content or unsafe URL schemes.
- Prefer plain text in Telegram.
- Never embed untrusted email HTML as trusted Rich Message markup.
- Normalize filenames; never use them as paths.
- Inspect selected file signatures (magic bytes) and compare them with the declared MIME type; filename extensions are warning signals, not proof of content.
- Suspicious executables get a warning and are never executed.
- OTP extraction is heuristic, not proof of authenticity.

## Attachments
- Enforce per-file, per-message and global pending-BLOB quotas before storing bytes.
- Implemented limits: 512 KiB per file, 768 KiB per email, 20 MiB pending BLOBs (admin-editable settings).
- TTL: 24 hours; retry limit: 5.
- Keep BLOBs only while upload is pending/retryable.
- After upload, store file_id and delete raw bytes.
- No public file URLs. Manual resend uses file_id when available.
- Signature detection covers selected formats only. It is heuristic, not antivirus or sandbox scanning; unknown formats can remain unclassified. Suspicious indicators produce a warning, not a malware verdict. Treat every attachment as untrusted.

## Database and state
- Use prepared D1 statements and database constraints.
- Make inbox creation/message persistence atomic where possible.
- Use outbox leases.
- Make cleanup bounded and idempotent.
- Validate JSON state loaded from D1.
- Never store credentials in settings.
- Never rewrite applied migrations.

## Abuse controls
Implemented D1 fixed-window rate limits currently cover inbox creation (10/hour), message/inbox search (30/min), and selected administrator mutation callbacks (60/min): user approve/disable/remove, domain toggle, and outbox retry. Onboarding and `/refresh` are not currently rate-limited, and the `text_input` action is defined but has no active call site. Rate-limit storage failures fail open with a warning log, so these limits are abuse controls rather than hard security boundaries. Per-user active-inbox limits are checked before insertion, not atomically reserved; concurrent creations can exceed the configured count (see [Security audit](SECURITY-AUDIT.md)). Apply per-user quotas, bound result counts, respect Telegram `retry_after` and use bounded backoff. Do not retry permanent errors indefinitely.

## Dependency security
- `postal-mime` is the only runtime dependency and parses untrusted inbound mail. It must stay at >= 4.2.1: earlier versions carry CVE-2026-125756 (High, sender spoofing) and CVE-2026-124016 (Medium, nested-multipart DoS). See docs/SECURITY-AUDIT.md.
- `npm audit` is blocked in the sandbox used for development (registry 403 `policy_denied`); re-run it from an unrestricted network before release and record the result. The historical "14 findings" claim is unverified.
- `esbuild` 0.21.5 (transitive via Vitest's Vite, dev-only) carries GHSA-67mh-4wv8-2f99 (dev-server CORS). No dev-server command exists in this repo; do not add `vite --host`, Vitest UI/Browser Mode, or `esbuild serve` without upgrading the toolchain first.

## Logging and privacy
Never log bot token, webhook secret, Cloudflare token, full email bodies, raw MIME, attachment bytes or sensitive callback state. Log safe request/update IDs, internal record IDs, status codes, durations and error categories only.

## Deployment security
GitHub Actions secrets: CLOUDFLARE_API_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_ID, TELEGRAM_WEBHOOK_SECRET.

The MHDLabs production account ID and D1 identifier are isolated in `wrangler.production.toml`; the portable `wrangler.toml` contains no production identifiers and uses an all-zero D1 placeholder. `wrangler.build.toml` contains only a dummy D1 UUID and must never be deployed. Scope the API Token to the relevant account and minimum Workers Script/secret and D1 migration permissions. Never use a Global API Key. Production deploy runs only from main and is guarded to the canonical repository.

## Incident response
If a credential is exposed: rotate it at source, update its GitHub Actions secret, run a controlled deployment to synchronize the Worker secret, review Actions/Cloudflare activity, and never paste the compromised value into a commit or issue.
