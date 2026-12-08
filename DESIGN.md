# DESIGN.md — TempMail-CFW

## Interface
The product UI lives inside Telegram. No standalone web dashboard or Mini App.

## Interaction
- Few clear actions per screen.
- Use Rich Messages for hierarchy, structured content, details, tables, copy actions and media.
- Use Inline Keyboard buttons for navigation callbacks.
- Edit the current dashboard message where possible; avoid chat flooding.
- Every control maps to a real server-authorized action.
- Show loading, empty, expired, disabled, retrying and error states.
- Destructive operations require confirmation.
- Keep regular-message fallback for unsupported clients or rich-rendering failures.

## User dashboard
Home; New inbox (random/custom → domain → lifetime → confirmation); Inbox list/detail; Message detail; Settings; Help.

## Administrator dashboard
A separate navigation tree: Overview, Users, User detail/limits, Domains, Global settings, Delivery queue/failures, Service health/statistics.

Never rely on hidden buttons for authorization. Every admin callback must be checked server-side.

## Rich Message hierarchy
- Clear heading for current screen.
- Compact sections/details for secondary information.
- Tables only for tabular admin data.
- Copy-text controls for addresses and OTPs where supported.
- Untrusted email content must never be treated as trusted Rich Message markup.
- Set is_rtl: true for Persian.

## Compatibility and localization
- Persian and English from first release.
- Store language per user.
- Do not assume every Telegram client renders every block identically.
- Fallback to sendMessage + Inline Keyboard.
- Errors are concise and actionable; no fake metrics or marketing filler.
