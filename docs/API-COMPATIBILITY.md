# Legacy API compatibility and retirement plan

## Status
The legacy REST API belongs to the previous TempMail-CFW product. The accepted direction is Telegram-first and does not promise a public REST API.

This file prevents uninformed deletion of behavior that may still be used by an external client.

## Routes to inventory
Historical/current code references routes such as:
- GET /health
- POST /email
- GET /email/check
- GET /email/:name
- DELETE /email/:name
- /api/v1/*
- /auth/*

Do not assume every documented route is currently implemented or externally consumed. Inspect route registration, tests, deployment behavior and repository history.

## Phase 0 requirements
1. Search the repository for route consumers and frontend dependencies.
2. Identify whether the deployed Worker receives traffic beyond Email Routing.
3. Ask the owner if an external integration is known when repository evidence is insufficient.
4. Record any route that must temporarily remain.
5. Remove the React panel and obsolete REST surface only after this inventory.
6. Keep any compatibility shim minimal, read-only where possible and separately tested.

## No silent compatibility promise
- Do not claim indefinite backward compatibility.
- Do not delete a route known to have active consumers without an approved migration.
- Do not preserve the entire legacy API solely because an old document says it is required.
- Record intentional breaks in CHANGELOG and this file.

## Target
The Telegram bot is the only supported end-user interface. Internal domain services are not exposed as public HTTP endpoints.
