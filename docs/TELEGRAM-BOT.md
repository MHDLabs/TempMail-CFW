# Telegram Bot — UX, Rich Messages and API contract

## Scope
Telegram is the complete user interface. There is no web dashboard or Mini App. User and administrator navigation are separate trees with separate authorization.

## Official references
- https://core.telegram.org/bots/api
- https://core.telegram.org/bots/api-changelog
- https://core.telegram.org/bots/features

Re-check the current official schema immediately before implementation. Do not copy stale third-party types.

Relevant methods: setWebhook, sendRichMessage, editMessageText with rich_message, sendMessage fallback, answerCallbackQuery and sendDocument.

## Rich Message requirements
- Prefer explicit blocks for predictable layout, or supported Rich Markdown/HTML when simpler.
- Set is_rtl: true for Persian.
- Use headings, lists, tables, details, expandable quotations, copy-text controls and document blocks when useful.
- Use Inline Keyboard markup for navigation callbacks.
- Keep a regular sendMessage + Inline Keyboard fallback.
- Rich Message is presentation, not authorization.

## Persistent dashboard
- Store chat_id/message_id when persistent editing is useful.
- Prefer editMessageText with rich_message for navigation.
- If editing fails or the message is gone, send a new dashboard and update its reference.
- Avoid duplicate dashboard messages.
- Acknowledge callback queries promptly.
- Handle stale callbacks and updates without a normal message object.
- Initial operation is private-chat only.

## Callback security
- callback_data is limited to 1–64 bytes.
- Include only short action and opaque identifier.
- Never include tokens, email body, address or trusted role flags.
- Derive actor from Telegram update, not callback data.
- Verify ownership/admin ID, status and expiry on every callback.
- Make operations idempotent where possible.
- Rate-limit expensive actions and confirm destructive actions.
- Store multi-step state server-side with short TTL.

## Onboarding
/start:
1. Read Telegram sender ID.
2. If equal to TELEGRAM_ADMIN_ID, open admin dashboard.
3. Otherwise look up user in D1.
4. Unknown/pending user sees access-pending state; never create unrestricted access.
5. Disabled user is denied.
6. Approved user chooses Persian/English if language is unset.
7. Open user dashboard.

Bootstrap the administrator from Worker secret, never from a user-facing promotion command.

## User commands
| Command | Behavior |
|---|---|
| /start | Onboarding/dashboard |
| /menu | User dashboard |
| /new | Create inbox |
| /inbox | List own inboxes |
| /refresh | Refresh inbox |
| /search | Search messages |
| /settings | User settings |
| /help | Help |

Commands are shortcuts; the dashboard exposes the same core capabilities.

## Inbox creation
Choose random/custom local part, validate custom input, select enabled domain, choose permitted lifetime, check global uniqueness, suggest alternatives if occupied, confirm and persist. D1 must enforce uniqueness; client state is not a reservation.

## Message detail
Show sender, recipient, subject, timestamp, heuristic OTP, plain text, safe sanitized content, attachment state, previous/next, refresh and back actions. Newest messages first. Sender content must never inject trusted bot markup or controls.

## Administrator dashboard
Separate screens for overview, users, user limits, domains, global settings, delivery queue/failures, health and statistics.

Commands: /admin, /users, /adduser, /removeuser, /user, /setlimit, /setmaxage, /domains, /settings, /stats, /status.

Every admin operation checks the configured numeric ID server-side. Destructive operations require confirmation and audit records.

## Localization
Persian and English from first release. Store language per user. Use translation dictionaries, RTL Persian and unambiguous copyable addresses/OTPs/timestamps.

## Failure handling
- 429: respect retry_after.
- Transient network/API failure: bounded outbox retry.
- Permanent errors (for example bot blocked): mark failed and show admin status.
- Edit failure: send a new dashboard.
- Unsupported Rich Message: fallback to regular message + Inline Keyboard.
- Stale callback: answer and offer refresh.
- Never retry permanent 4xx forever.
