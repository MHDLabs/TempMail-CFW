# PRODUCT.md — TempMail-CFW

**Owner:** MHDLabs · **License:** MIT · **Runtime:** Cloudflare Workers · **Interface:** Telegram bot · **Production Worker:** email · **Version:** 0.2.0

## Product definition
A private Telegram-native temporary email service. Approved users create disposable addresses, receive inbound mail and manage messages in Telegram. One administrator manages users, domains, limits and service settings through a separate dashboard in the same bot.

## Roles

### Approved user
- Starts the bot and selects Persian or English.
- Creates random or custom inboxes across enabled domains.
- Reads, refreshes, searches, extends or deletes only their own inboxes.
- Receives new-mail notifications and opens message details/attachments.
- Cannot access another user's data or administrator operations.

### Single administrator
- Identified only by TELEGRAM_ADMIN_ID.
- Has a separate administrator navigation tree.
- Can approve/disable users, manage limits/domains/settings, inspect delivery health and view operational statistics.
- Cannot delegate admin privileges.
- Sensitive operations require confirmation and are written to the audit log.

No public registration or multi-admin RBAC.

## User journeys
1. /start validates Telegram identity and account status.
2. Pending/disabled users see an access state; approved users get the dashboard (language selectable at any time).
3. User opens dashboard and creates random/custom address.
4. User chooses domain and allowed lifetime; D1 enforces global uniqueness.
5. Cloudflare Email Routing delivers mail to Worker.
6. Worker validates recipient, parses MIME, deduplicates and persists message.
7. D1 outbox delivers Telegram notification (cron every 5 minutes + opportunistic refresh).
8. User reads message, OTP and supported attachments.
9. Expiry/deletion revokes access immediately; Cron later removes data.

## User dashboard
New inbox, My inboxes, Messages, Settings, Help.
Commands: /start, /menu, /new, /inbox, /refresh, /search, /settings, /help, /cancel.
Buttons are the primary experience; commands are shortcuts.

## Administrator dashboard
Separate sections: Overview/health, Users, User detail and limits, Domains, Global settings, Delivery queue/failures, Statistics.
Commands: /admin, /users, /domains, /stats, /status, /adduser, /user. User approve/disable/remove, limit overrides, domain toggles and setting edits run as confirmed dashboard actions (callbacks), each checked server-side against TELEGRAM_ADMIN_ID. `/start` for the administrator opens the admin dashboard directly.

## Email and attachments
- Inbound only; no SMTP sending.
- Newest messages first; simple search (LIKE, escaped).
- Deduplicate by Message-ID plus deterministic content fingerprint when no Message-ID exists.
- OTP extraction is heuristic, never proof of authenticity.
- Sanitize HTML; never execute remote content. Email HTML is never embedded as trusted bot markup.
- Small attachments are stored temporarily as D1 BLOBs, sent through Telegram, then raw bytes are deleted after success.
- Keep Telegram file_id for resend; suspicious files get a warning and are never executed; nothing is silently blocked on heuristics alone.
- Transient D1/Telegram failures during ingestion are never converted into permanent SMTP rejection: the handler throws so Cloudflare returns a temporary 4xx and the sender retries.

## Out of scope
For v0.2.0: standalone web panel, Telegram Mini App, public REST API product surface, public registration, multiple admins, R2, public object URLs, outbound SMTP/IMAP, mandatory AI, Durable Objects/Queues/Vectorize, exactly-once Telegram delivery.

A separate standalone web panel outside Telegram is planned as a post-release phase. It is not part of v0.2.0; its scope, authentication, API boundary and architecture must be designed independently before implementation. The retired React panel and REST API are not a starting point.

## Implemented defaults (admin-editable in D1 `settings`; env vars are seed/fallback only)
| Setting | Value |
|---|---:|
| Default inbox lifetime | 24 hours (86,400 s) |
| Minimum inbox lifetime | 5 minutes (300 s) |
| Maximum inbox lifetime | 7 days (604,800 s) |
| Active inbox limit | 5 per user (per-user override supported) |
| Random local-part | 16 hex chars (CSPRNG, 8 random bytes) |
| Maximum email size | 1 MiB |
| Maximum attachment | 512 KiB |
| Attachments per email | 768 KiB total |
| Pending attachment BLOB quota | 20 MiB |
| Pending attachment TTL | 24 hours |
| Delivery retry limit | 5 (exponential backoff + jitter, `retry_after` honoured) |
| Message order | Newest first |
| Callback TTL | 24 h (confirmations 15 min) |
| Cron interval | 5 minutes |

Limits were chosen against verified platform constraints: D1 max row/BLOB 2,000,000 bytes (512 KiB attachments fit comfortably), Telegram `sendDocument` multipart upload, and Email Routing's single-recipient invocation model. Rationale is recorded in docs/DECISIONS.md (D-030, D-032).

## Success criteria
Real inbound messages reach the right inbox; ownership and admin boundaries hold; duplicate updates/emails are controlled; notifications/attachments retry; expiry is immediate; dashboards are localized and navigable with fallback; tests pass; main-branch runtime changes deploy the existing email Worker. Live end-to-end verification still requires owner-approved testing (see docs/ROADMAP.md).
