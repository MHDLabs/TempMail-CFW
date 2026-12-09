import { loadSettings, requireTelegramConfig } from "./config";
import { runCleanup } from "./services/cleanupService";
import { processOutbox } from "./services/deliveryService";
import { ingestEmail, TransientIngestError } from "./services/emailIngestService";
import { TelegramApi } from "./telegram/api";
import { handleTelegramUpdate } from "./telegram/handler";
import type { Env } from "./types/env";
import { log } from "./utils/log";
import { createRequestId } from "./utils/requestId";

export const WORKER_VERSION = "0.2.0";

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i)!;
  }
  return result === 0;
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" },
  });
}

/**
 * Telegram-only Worker.
 *
 * HTTP surface (intentionally minimal — no public product API):
 *  - POST /telegram  Telegram webhook (secret-token verified, update deduped)
 *  - GET  /health    Operational liveness probe (no sensitive data)
 *  - anything else   404
 *
 * Email surface: the `email()` handler stores mail in D1 and enqueues a
 * durable notification. Telegram delivery runs on cron and opportunistically
 * from /refresh — never via waitUntil() from the email handler, because
 * deferred work can delay the SMTP reply and cause redelivery.
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const requestId = createRequestId();
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      try {
        await env.DB.prepare("SELECT 1 AS ok").first();
        return jsonResponse(
          { status: "ok", service: "tempmail-cfw", version: WORKER_VERSION },
          200,
        );
      } catch {
        return jsonResponse({ status: "degraded", service: "tempmail-cfw" }, 503);
      }
    }

    if (request.method === "POST" && url.pathname === "/telegram") {
      let cfg;
      try {
        cfg = requireTelegramConfig(env);
      } catch (err) {
        log("error", "telegram config incomplete", {
          requestId,
          error: err instanceof Error ? err.message : "unknown",
        });
        return jsonResponse({ error: "service_unavailable" }, 503);
      }
      const presented = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
      if (!constantTimeEqual(presented, cfg.webhookSecret)) {
        log("warn", "webhook secret mismatch", { requestId });
        return jsonResponse({ error: "unauthorized" }, 401);
      }
      let update: unknown;
      try {
        update = await request.json();
      } catch {
        return jsonResponse({ error: "invalid_update" }, 400);
      }
      const api = new TelegramApi(cfg.token);
      try {
        // Do not acknowledge an update until its handler has completed. A 503
        // lets Telegram retry transient D1/API failures instead of losing work.
        await handleTelegramUpdate({ env, api }, update);
        return jsonResponse({ ok: true }, 200);
      } catch (err) {
        log("error", "telegram update failed; requesting retry", {
          requestId,
          error: err instanceof Error ? err.message : "unknown",
        });
        return jsonResponse({ error: "temporary_failure" }, 503);
      }
    }

    return jsonResponse({ error: "not_found" }, 404);
  },

  async email(message: ForwardableEmailMessage, env: Env, _ctx: ExecutionContext): Promise<void> {
    try {
      const result = await ingestEmail(message, env);
      if (result.status === "rejected") {
        log("info", "email rejected (permanent)", {
          status: result.status,
          reason: result.reason ?? "unknown",
          to: message.to,
        });
      }
    } catch (err) {
      if (err instanceof TransientIngestError) {
        // Transient failure: propagate so Cloudflare returns a temporary 4xx
        // and the sending server retries. Never call setReject() here:
        // that would turn a retryable outage into permanent mail loss.
        log("error", "email handler transient failure", {
          error: err.message,
          to: message.to,
        });
        throw err;
      }
      log("error", "email handler failure", {
        error: err instanceof Error ? err.message : "unknown",
        to: message.to,
      });
      throw err;
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        try {
          const settings = await loadSettings(env);
          const cfg = requireTelegramConfig(env);
          const api = new TelegramApi(cfg.token);
          const delivery = await processOutbox(env, api, settings, {
            limit: 20,
            leaseSeconds: 120,
          });
          log("info", "scheduled outbox processing", { ...delivery });
          await runCleanup(env, settings);
        } catch (err) {
          log("error", "scheduled run failed", {
            error: err instanceof Error ? err.message : "unknown",
          });
        }
      })(),
    );
  },
};
