# Architecture Decision Record — TempMail-CFW

Accepted decisions that implementation must not silently reverse.

| ID | Decision |
|---|---|
| D-001 | Telegram bot is the only end-user interface |
| D-002 | No standalone web panel or Telegram Mini App |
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
| D-021 | One Cloudflare API Token secret; account ID stays in wrangler.toml |
| D-022 | Bot token, admin ID and webhook secret are GitHub Actions secrets synchronized to Worker secrets |

## Proposed operational defaults
Numeric limits in PRODUCT.md are implementation starting points. Validate them against Cloudflare and Telegram constraints before locking them into settings or migrations.

## Compatibility and migration
The current deployed Worker is the legacy implementation. Before removing old routes, web assets, KV bindings or old D1 columns, Phase 0 must inspect callers and identify externally used endpoints. The target product does not promise a permanent public REST API. Any retained compatibility shim must be deliberately scoped and documented.

## Change policy
Reversing an accepted decision requires an explicit owner decision and an update to this file before implementation.
