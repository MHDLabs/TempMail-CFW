# API surface — Telegram-first product

## Product API decision
TempMail-CFW does not expose a supported public REST API as its product interface. Users interact through the Telegram bot.

The current repository still contains legacy HTTP routes from the previous web/API product. They are implementation artifacts, not the target contract. Phase 0 must inventory all callers and decide whether a minimal compatibility route is required before removing them.

## Telegram update interface
The application receives Telegram updates through a webhook configured with setWebhook:
- HTTPS only.
- Validate X-Telegram-Bot-Api-Secret-Token.
- Accept only update types required by the product.
- Deduplicate by update_id.
- Restrict initial interaction to private chats.
- Return success only after durable acceptance/processing according to the idempotency design.

## Telegram outbound interface
Use only required Bot API methods:
- sendRichMessage for structured dashboards and message details.
- editMessageText with rich_message for dashboard navigation.
- sendMessage with Inline Keyboard as compatibility fallback.
- answerCallbackQuery for prompt callback acknowledgement.
- sendDocument for small attachment uploads.

See [TELEGRAM-BOT.md](TELEGRAM-BOT.md) and https://core.telegram.org/bots/api.

## Internal application contracts
Keep domain services independent from Telegram transport:
UserService, InboxService, MessageService, EmailIngestService, AttachmentService, NotificationOutboxService, SettingsService and AdminService.

Exact TypeScript interfaces and module paths are implementation decisions. Do not invent HTTP endpoints to mirror these services.

## Legacy REST and OpenAPI
- docs/openapi.yaml describes the earlier REST-oriented implementation and is not an active product API specification.
- docs/API-COMPATIBILITY.md records old routes and the migration decision.
- Do not expand or promise legacy endpoints unless owner explicitly approves a compatibility requirement.
- If a legacy health endpoint is retained, keep it read-only and expose no inbox/admin data.

## Errors
Telegram-facing errors must be localized and actionable. Internal logs use safe error categories and correlation IDs. Never return stack traces, D1 SQL, secrets or raw MIME to users.
