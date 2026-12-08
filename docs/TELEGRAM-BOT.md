# Telegram Bot — UX, Rich Messages and API contract

## Scope
Telegram is the complete user interface. There is no web dashboard or Mini App. User and administrator navigation are separate trees with separate authorization.

## Official references (verified 2026-12-08, Bot API 10.5)
- https://core.telegram.org/bots/api
- https://core.telegram.org/bots/api-changelog
- https://core.telegram.org/bots/features

Re-check the current official schema before changing request/response payloads. Do not copy stale third-party types.

Methods used: `setWebhook` (owner setup, outside the Worker), `sendRichMessage`, `editMessageText` (with `rich_message`), `editMessageReplyMarkup`, `sendMessage` fallback, `answerCallbackQuery`, `deleteMessage`, `sendDocument`.

## Rich Messages (implemented)
- `sendRichMessage` with `InputRichMessage.html` (exactly one content form), `is_rtl: true` for Persian, `skip_entity_detection: true`.
- Rich HTML uses only verified tags: `h2`/`h3`, `p`, `pre`, `footer`, `table` (compact), `details`/`summary`, `tg-button`/`tg-button-row` (types `callback_data`, `copy_text`, `url`). Content is capped at 32,000 chars (API limit 32,768).
- Business logic builds format-independent `Screen` objects (`src/telegram/rich.ts`); the renderer escapes every dynamic value at construction. Sender-controlled email content is rendered only through escaped fragments — never as trusted markup.
- If the rich call fails permanently, the presenter falls back to `sendMessage` + inline keyboard; if that fails on entities, plain text is the last resort. Retryable errors (429/5xx/network) propagate to the outbox instead of falling back.
- `editMessageText` accepts `rich_message`; "message is not modified" is normalized to success. If an edit fails (deleted/too old), a replacement dashboard is sent and its reference stored in `ui_state`.

## Persistent dashboard
- `ui_state` stores `chat_id`/`message_id`/`message_kind` per user; navigation and text-input flows edit that same dashboard message instead of sending a new prompt message.
- Dashboard screens include a close action that deletes the dashboard message and clears its saved UI state.
- Telegram does not support typing into an already-sent bot message; users send text as normal chat messages, and the bot updates the existing dashboard post with the result.
- Acknowledge callback queries promptly; `answerCallbackQuery` failures never fail the update.
- Handle stale callbacks (unknown/expired registry id) with an alert answer and no state change.
- Private chats only. Webhook `allowed_updates` should be `["message", "callback_query"]`.

## Callback security
- `callback_data` is `cb_<16 chars>` (19 bytes, well under the 64-byte limit), an opaque D1 registry id. No tokens, addresses, email content or role flags in callback data.
- Registry rows carry owner, kind, JSON payload, expiry (24 h; confirmations 15 min).
- Derive actor from the Telegram update, not callback data. Verify owner, admin kind, account gate, and expiry on every callback, before dispatch.
- Destructive actions use confirmation callbacks; multi-step state lives server-side in `ui_state` with a 30-minute TTL.
- Rate limits (D1): inbox creation 10/hour, search 30/min, admin mutations 60/min, text input 30/min.

## Webhook setup (automated by production deployment)
The production `deploy` workflow performs webhook registration after the existing Worker is deployed:
1. It reads `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` from GitHub Actions secrets; never paste either value into chat, code, or logs.
2. It preserves an existing HTTPS webhook URL ending in `/telegram` (including a custom domain). If no valid URL is registered, it discovers the Cloudflare Workers account subdomain and uses `https://email.<account-subdomain>.workers.dev/telegram`.
3. It calls `setWebhook` with the configured `secret_token` and `allowed_updates=["message","callback_query"]`, without discarding pending updates.
4. It calls `getWebhookInfo` and verifies that Telegram reports the expected URL.

For a custom endpoint or an account with `workers.dev` disabled, run GitHub Actions → Deploy production Worker → Run workflow, choose `deploy`, and provide the full HTTPS URL ending in `/telegram` in the optional `webhook_url` input.

To rotate the webhook secret, update the GitHub Actions secret and run the `sync-secrets` action, then run `deploy` so the workflow re-registers the webhook with the new secret. Never send the bot token or webhook secret to the user-facing bot.

## Onboarding
/start:
1. Read Telegram sender ID.
2. Look up user in D1; unknown users are created as `pending` (language `fa` default). The administrator (ID equal to `TELEGRAM_ADMIN_ID`) is auto-approved.
3. Pending users see the access-pending state with language buttons; never create unrestricted access.
4. Disabled users are denied immediately.
5. Approved users get the dashboard. `/start` for the administrator opens the admin dashboard; `/menu` opens the user dashboard.
6. Language can be changed from Settings at any time; it is stored per user.

Bootstrap the administrator from the Worker secret, never from a user-facing promotion command.

## User commands
| Command | Behavior |
|---|---|
| /start | Onboarding; admin dashboard for the administrator |
| /menu | User dashboard |
| /new | Create inbox (random/custom → domain → lifetime) |
| /inbox | List own inboxes; search by display name or address from the inbox list |
| /refresh | Refresh + opportunistically deliver pending notifications |
| /search | Search own messages |
| /settings | User settings (language, limits view) |
| /help | Help |
| /cancel | Cancel the active multi-step flow |

Commands are shortcuts; the dashboard exposes the same core capabilities.

## Inbox creation
Choose random/custom local part, validate custom input, select an enabled domain and permitted lifetime, then optionally collect a separate display name. The display name is stored in `inboxes.display_name` and never changes the email address. Check global uniqueness (D1 unique constraints are the authority; client state is not a reservation), suggest alternatives if occupied, and persist. Inbox creation only succeeds for configured domains (D1 row or env-seed name).

## Message detail
Show sender, recipient, subject, timestamp (Asia/Tehran), heuristic OTP, plain text, safe sanitized content, attachment state, previous/next, refresh and back actions. Newest messages first. Sender content must never inject trusted bot markup or controls.

## Administrator dashboard
Separate screens for overview, users, user limits, domains, global settings, delivery queue/failures, health and statistics.

Commands: /admin, /users, /domains, /stats, /status, /adduser, /user. All other admin operations (approve/disable/remove user, set per-user limits, toggle domains, edit settings, retry outbox rows) are confirmed dashboard callbacks.

Every admin operation checks the configured numeric ID server-side. Destructive operations require confirmation and audit records (`audit_log`).

## Localization
Persian and English from first release. Store language per user. Translation dictionaries (`src/i18n/`), RTL Persian (`is_rtl`), Asia/Tehran dates, Persian digits in durations, unambiguous copyable addresses/OTPs/timestamps.

## Failure handling
- 429: respect `retry_after` (surfaced as `TelegramRetryableError.retryAfterSeconds`, honoured by outbox backoff).
- Transient network/API failure: bounded outbox retry.
- Permanent errors (for example bot blocked): mark failed and show admin status.
- Edit failure: send a new dashboard.
- Unsupported Rich Message: fallback to regular message + Inline Keyboard.
- Stale callback: answer with an alert and offer refresh.
- Never retry permanent 4xx forever.
