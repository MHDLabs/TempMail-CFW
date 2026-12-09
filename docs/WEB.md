# Standalone web panel — post-release phase

## Current release status

The legacy React/Vite panel was removed on 2026-12-08 as part of the Telegram-first v0.2.0 rebuild. It is not part of the current release, and the old `web/` implementation, REST routes, panel-password/session authentication and static assets must not be restored as-is.

## Planned direction

A separate standalone web panel, outside Telegram, is planned as a post-release development phase. This is a future project phase, not an implemented feature or a promise of a particular UI/API contract.

Before implementation, define the panel's purpose, user journeys, authentication and session model, API boundary, authorization/ownership rules, deployment target and how it relates to the existing Telegram bot. Reuse domain services where appropriate, but do not revive the retired React app or legacy API without a fresh security and architecture review.

Do not begin this phase as part of the v0.2.0 release work. Start only after the release is published and the owner explicitly opens the web-panel phase.

*Built with care by MHDLabs.*
