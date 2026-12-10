# API surface — Telegram-first product

## Product API decision
TempMail-CFW does not expose a supported public REST API as its product interface. Users interact through the Telegram bot.

The legacy HTTP routes (Hono app, `/api/v1/*`, `/auth/*`, panel-password sessions) were removed on 2026-12-08 with the rest of the legacy implementation. They are not available in any form.

## Implemented HTTP surface
Only two routes exist in `src/index.ts`:

| Route | Purpose |
|---|---|
| `POST /telegram` | Telegram webhook. Requires the `X-Telegram-Bot-Api-Secret-Token` header (constant-time check, 401 on mismatch). Updates are deduplicated by `update_id`. |
| `GET /health` | Liveness probe. Returns `{status, service, version}` (or 503 `degraded` when D1 is unreachable). Exposes no sensitive data. |

Everything else returns 404 with `{error: "not_found"}`.

## Telegram update interface
The application receives Telegram updates through a webhook configured with setWebhook:
- HTTPS only.
- Validate X-Telegram-Bot-Api-Secret-Token.
- Accept only update types required by the product (`message`, `callback_query`).
- Deduplicate by update_id.
- Restrict initial interaction to private chats.
- Acknowledge with `200` only after the update handler completes successfully. Transient handler failures return `503` so Telegram can retry; processing is not deferred to `waitUntil`.

## Telegram outbound interface
Use only required Bot API methods:
- sendRichMessage for structured dashboards and message details.
- editMessageText with rich_message for dashboard navigation.
- sendMessage with Inline Keyboard as compatibility fallback.
- answerCallbackQuery for prompt callback acknowledgement.
- sendDocument for small attachment uploads.

See [TELEGRAM-BOT.md](TELEGRAM-BOT.md) and https://core.telegram.org/bots/api.

## Internal application contracts
Keep domain services independent from Telegram transport: inbox, message, email-ingest, delivery/outbox, settings and admin use cases live in `src/services/` and `src/repositories/`. Exact TypeScript interfaces and module paths are implementation decisions. Do not invent HTTP endpoints to mirror these services.

## Legacy REST and OpenAPI
- docs/openapi.yaml describes the earlier REST-oriented implementation and is a historical reference only — retired, not an active specification.
- docs/API-COMPATIBILITY.md records the removal decision and the deliberate break.
- Do not expand or promise legacy endpoints unless the owner explicitly approves a compatibility requirement.

## Errors
Telegram-facing errors must be localized and actionable. Internal logs use safe error categories and correlation IDs. Never return stack traces, D1 SQL, secrets or raw MIME to users.
