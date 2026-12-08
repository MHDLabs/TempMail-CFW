# Security audit status

## Status: historical audit, not a certification
The earlier audit described the legacy web/API implementation and its R2/session model. It is not evidence that the Telegram-first architecture is implemented or secure.

## Known transition risks
- Legacy React panel and REST routes remain in source.
- Existing D1 schema contains legacy session and R2-related columns.
- Worker configuration still includes KV and static web assets.
- Telegram webhook, user authorization, callback security, outbox and attachment delivery are not implemented yet.
- Do not claim production readiness until roadmap security tests pass.

## Required audit coverage
- Telegram webhook secret verification.
- Admin ID immutability and role boundary.
- User approval and disabled-user handling.
- Cross-user inbox/message/attachment access.
- Callback replay, stale state and update deduplication.
- HTML and MIME parser safety.
- Attachment size/type validation and D1 BLOB quotas.
- Outbox leases, retry and duplicate-send crash window.
- Inbox expiry and deletion.
- Secret synchronization and deployment permissions.
- Logging and retention review.

## Historical note
The 2026-11-06 audit covered the previous feature branch and web panel. Re-verify every control against the new implementation.
