# Legacy web panel — retirement notice

## Status
The React/Vite web panel is not part of the target product. The accepted design is a Telegram-only interface with separate user and administrator dashboards. There will be no standalone web panel or Telegram Mini App.

## Current repository state
The web/ directory and Worker static asset configuration still exist in the legacy implementation. Do not remove them blindly.

Phase 0 of ROADMAP.md must inventory route/asset dependencies, check external API consumers and deployed behavior, prepare a migration plan, then remove the SPA and asset binding only when replacement Telegram flows and operational checks are ready.

Until removal is complete, the deployment workflow conditionally builds the legacy web workspace when it exists.

This document is retained only to make the transition explicit.
