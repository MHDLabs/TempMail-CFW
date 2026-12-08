# Legacy API compatibility — retired 2026-12-08

## Status: removed, no compatibility shim retained
The legacy REST API was removed on 2026-12-08 together with the React panel, Hono routes, panel-password/session auth, KV/AI bindings and static assets (v0.2.0). The HTTP surface is now only `POST /telegram` and `GET /health`.

## What was removed
- `GET /health` (legacy JSON shape) — replaced by the minimal liveness probe in `src/index.ts` (same path, different contract: no inbox/admin data, no auth).
- `POST /email`, `GET /email/check`, `GET /email/:name`, `DELETE /email/:name`
- `/api/v1/*` (inboxes/messages/admin), `/auth/*`
- The `worker.js` single-file legacy worker (untracked local artifact, deleted; never referenced by `wrangler.toml`)

## Inventory result
No in-repository consumers of the old routes existed: the only client was the deleted `web/` app itself, and no other code, test, or document referenced the routes as a live contract. Whether an *external* consumer used them cannot be determined from the repository. The removal is therefore a deliberate, documented break:

- Do not claim indefinite backward compatibility — none is offered.
- The owner should confirm no external integration depended on the old routes before treating the removal as final in production.
- If a compatibility requirement emerges, it must be explicitly approved, minimally scoped, read-only where possible, separately tested, and recorded in docs/DECISIONS.md. The default answer is no.

## Target
The Telegram bot is the only supported end-user interface. Internal domain services are not exposed as public HTTP endpoints.
