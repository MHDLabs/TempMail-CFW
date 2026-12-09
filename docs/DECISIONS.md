# Architecture Decision Record — TempMail-CFW

Accepted decisions that implementation must not silently reverse.

| ID | Decision |
|---|---|
| D-001 | Telegram bot is the only end-user interface |
| D-002 | No standalone web panel or Telegram Mini App in the v0.2.0 release |
| D-003 | User and administrator dashboards are separate menu trees in the same bot |
| D-004 | Exactly one administrator, configured by Telegram numeric user ID |
| D-005 | Only approved users can use the service |
| D-006 | Telegram user ID is the canonical user identity |
| D-007 | Cloudflare Workers + Email Routing + D1 |
| D-008 | No R2; D1 temporarily stores small attachment BLOBs |
| D-009 | After successful Telegram upload, keep file_id and delete raw BLOB |
| D-010 | No outbound SMTP or public REST API product surface |
| D-011 | Random/custom inbox names and multiple selectable domains |
| D-012 | Per-user language selection at onboarding |
| D-013 | Immediate notifications plus manual refresh |
| D-014 | Per-user active inbox limit overrides global default |
| D-015 | Custom local-part is globally unique |
| D-016 | Newest messages first, simple search and duplicate detection |
| D-017 | Suspicious attachments show a warning; never execute them |
| D-018 | Attachment failures retry and support manual resend |
| D-019 | Production Worker remains named email |
| D-020 | GitHub Actions deploys runtime changes pushed to main |
| D-021 | One Cloudflare API Token secret; production account ID is isolated in wrangler.production.toml |
| D-022 | Bot token, admin ID and webhook secret are GitHub Actions secrets synchronized to Worker secrets |
| D-023 | Drop Hono/KV/AI/assets entirely; plain fetch handler. D1 is the only store |
| D-024 | Rich Messages via verified `html` mode + InlineKeyboardMarkup actions; standard `sendMessage` fallback on rich failure; no speculative block JSON, no drafts/widgets |
| D-025 | Settings live in D1 `settings` table, admin-editable; env vars are seed/fallback only |
| D-026 | Domains live in D1, seeded from `EMAIL_DOMAINS` when the table is empty; DB wins after |
| D-027 | Ingest is atomic via one D1 batch (message + attachments + outbox); transient failures throw (SMTP 4xx retry), permanent conditions `setReject` (5xx) |
| D-028 | Notifications via D1 outbox + cron every 5 min + opportunistic `waitUntil` processing from the webhook handler only (never `waitUntil` from the email handler) |
| D-029 | Callbacks are opaque D1 registry ids (`cb_<16 chars>`); all authorisation re-checked server-side on every callback; callbacks expire (24 h; confirmations 15 min) |
| D-030 | Attachments: D1 BLOB, magic-byte validation, suspicious = warn + deliver, never silent block; file_id persisted, raw BLOB cleared after delivery |
| D-031 | Rate limits in D1 (no KV). Legacy REST/web code deleted, not shimmed |
| D-032 | Default inbox lifetime 24 h (86,400 s), max 7 d (604,800 s), min 300 s, 5 active inboxes/user. Mission §9 reference values; override the earlier PRODUCT.md proposals (1 h / 24 h / 3). Display timezone for dates is Asia/Tehran |
| D-033 | Inbox creation only for configured domains: a D1 domain row, or an env-seed name materialized lazily on first use. Arbitrary domain names never create phantom domains |
| D-034 | `postal-mime` pinned to >= 4.2.1: versions < 4.2.1 carry CVE-2026-125756 (High, sender spoofing via address-parser truncation) and CVE-2026-124016 (Medium, algorithmic-complexity DoS via nested multipart). The parser handles untrusted inbound mail, so this is a production-security floor, not a cosmetic bump |
| D-036 | A standalone web panel outside Telegram is a separate post-release phase; do not restore the retired React panel/API without a fresh design and security review |

## Implemented operational defaults
The numeric limits in PRODUCT.md are the implemented, admin-editable values (D-032). Env vars in portable `wrangler.toml` seed them; D1 `settings` rows win. `loadSettings` clamps min ≤ default ≤ max defensively.

## Compatibility and migration
The legacy REST/web implementation was removed on 2026-12-08 (React SPA, Hono routes, panel-password/session auth, KV/AI bindings, static assets). No in-repository consumers of the old HTTP routes existed (no frontend or client code referenced them besides the deleted `web/` app itself). No compatibility shim was retained: the HTTP surface is `POST /telegram` and `GET /health` only. Whether an *external* consumer used the old routes cannot be determined from the repository; the removal is a deliberate, documented break (see docs/API-COMPATIBILITY.md). The owner should confirm no external integration depended on the old routes before relying on the removal in production. Historical migrations 0001/0002 were never edited; 0003 is additive only.

## Change policy
Reversing an accepted decision requires an explicit owner decision and an update to this file before implementation.


## Deployment configuration decision (2026-12-09)
- Portable `wrangler.toml` omits the account ID and uses an all-zero D1 placeholder that Cloudflare replaces when provisioning each installation.
- `wrangler.production.toml` retains the MHDLabs production Worker/database identity and is used only by the canonical repository's guarded production workflow.
- `wrangler.build.toml` contains a dummy D1 UUID for dry-run bundling only; it must never be deployed.
