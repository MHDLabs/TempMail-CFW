import { checkRateLimit } from "../repositories/stateRepo";
import type { Env } from "../types/env";
import { Errors } from "../utils/errors";
import { log } from "../utils/log";

export type RateLimitAction = "create_inbox" | "search" | "admin_mutation" | "text_input";

const LIMITS: Record<RateLimitAction, { limit: number; windowSeconds: number }> = {
  create_inbox: { limit: 10, windowSeconds: 3600 },
  search: { limit: 30, windowSeconds: 60 },
  admin_mutation: { limit: 60, windowSeconds: 60 },
  text_input: { limit: 30, windowSeconds: 60 },
};

/**
 * D1-backed fixed-window rate limit. Storage failures fail open with a
 * warning: a D1 outage must not turn into a denial of service for every
 * user, and the limit is abuse mitigation, not a security boundary.
 */
export async function assertRateLimit(
  env: Env,
  userId: number,
  action: RateLimitAction,
): Promise<void> {
  const cfg = LIMITS[action];
  let allowed: boolean;
  try {
    allowed = await checkRateLimit(env, `u:${userId}`, action, cfg.limit, cfg.windowSeconds);
  } catch (err) {
    log("warn", "rate limit check failed (fail open)", {
      error: err instanceof Error ? err.message : "unknown",
    });
    return;
  }
  if (!allowed) throw Errors.tooManyAttempts();
}
