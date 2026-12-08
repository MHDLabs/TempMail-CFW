# PRODUCT.md — TempMail-CFW

**Owner:** MHDLabs · **License:** MIT · **Runtime:** Cloudflare Workers · **Interface:** Telegram bot · **Production Worker:** email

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
- Sensitive operations require confirmation.

No public registration or multi-admin RBAC.

## User journeys
1. /start validates Telegram identity and account status.
2. Pending/disabled users see an access state; approved users choose language if unset.
3. User opens dashboard and creates random/custom address.
4. User chooses domain and allowed lifetime; D1 enforces global uniqueness.
5. Cloudflare Email Routing delivers mail to Worker.
6. Worker validates recipient, parses MIME, deduplicates and persists message.
7. D1 outbox delivers Telegram notification.
8. User reads message, OTP and supported attachments.
9. Expiry/deletion revokes access immediately; Cron later removes data.

## User dashboard
New inbox, My inboxes, Messages, Settings, Help.
Commands: /start, /menu, /new, /inbox, /refresh, /search, /settings, /help.

## Administrator dashboard
Separate sections: Overview/health, Users, User detail and limits, Domains, Global settings, Delivery queue/failures, Statistics.
Commands: /admin, /users, /adduser, /removeuser, /user, /setlimit, /setmaxage, /domains, /settings, /stats, /status.

## Email and attachments
- Inbound only; no SMTP sending.
- Newest messages first; simple search.
- Deduplicate by Message-ID plus deterministic fallback.
- OTP extraction is heuristic, never proof of authenticity.
- Sanitize HTML; never execute remote content.
- Small attachments are stored temporarily as D1 BLOBs, sent through Telegram, then raw bytes are deleted after success.
- Keep Telegram file_id for resend; suspicious executables get a warning and are never executed.

## Out of scope
Standalone web panel, Telegram Mini App, public REST API product surface, public registration, multiple admins, R2, public object URLs, outbound SMTP/IMAP, mandatory AI, Durable Objects/Queues/Vectorize without proven need, exactly-once Telegram delivery.

## Proposed defaults (not current runtime behavior)
| Setting | Initial proposal |
|---|---:|
| Default inbox lifetime | 1 hour |
| Maximum inbox lifetime | 24 hours |
| Active inbox limit | 3 per user |
| Random local-part length | 10 |
| Maximum email size | 1 MiB |
| Maximum attachment | 512 KiB |
| Attachments per email | 768 KiB total |
| Pending attachment BLOB quota | 20 MiB |
| Pending attachment TTL | 24 hours |
| Delivery retry limit | 5 |
| Message order | Newest first |

Validate all limits against D1, Worker memory, Email Routing and Telegram limits before release. These values remain proposals until implementation validation.

## Success criteria
Real inbound messages reach the right inbox; ownership and admin boundaries hold; duplicate updates/emails are controlled; notifications/attachments retry; expiry is immediate; dashboards are localized and navigable with fallback; tests pass; main-branch runtime changes deploy the existing email Worker.
