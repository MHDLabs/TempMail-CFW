import { getDb } from "../storage/d1";
import {
  listExpiredInboxIds,
  listInboxIdsForDisabledUsers,
  purgeInbox,
} from "../repositories/inboxRepo";
import { deleteOldOutboxRows } from "../repositories/outboxRepo";
import {
  deleteExpiredCallbacks,
  deleteOldProcessedUpdates,
  deleteOldRateLimits,
} from "../repositories/stateRepo";
import type { Env, Settings } from "../types/env";
import { log } from "../utils/log";

/**
 * Bounded, idempotent scheduled cleanup. Every step is capped so a cron
 * invocation can never run away; the next invocation continues where the
 * previous one stopped. Expired/disabled access is enforced at read time
 * everywhere, so cleanup timing never affects authorization.
 */
export interface CleanupStats {
  inboxesDeleted: number;
  disabledUserInboxesDeleted: number;
  expiredAttachmentBlobsCleared: number;
  callbacksDeleted: number;
  updatesDeleted: number;
  outboxRowsDeleted: number;
  rateLimitsDeleted: number;
  sessionsDeleted: number;
}

const BATCH = 25;

export async function runCleanup(
  env: Env,
  settings: Settings,
  options: { batchSize?: number } = {},
): Promise<CleanupStats> {
  const batchSize = options.batchSize ?? BATCH;
  const db = getDb(env);
  const now = new Date();
  const nowIso = now.toISOString();
  const stats: CleanupStats = {
    inboxesDeleted: 0,
    disabledUserInboxesDeleted: 0,
    expiredAttachmentBlobsCleared: 0,
    callbacksDeleted: 0,
    updatesDeleted: 0,
    outboxRowsDeleted: 0,
    rateLimitsDeleted: 0,
    sessionsDeleted: 0,
  };

  for (const inboxId of await listExpiredInboxIds(env, nowIso, batchSize)) {
    try {
      await purgeInbox(env, inboxId);
      stats.inboxesDeleted += 1;
    } catch (err) {
      log("error", "cleanup inbox failed", {
        inboxId,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  for (const inboxId of await listInboxIdsForDisabledUsers(env, batchSize)) {
    try {
      await purgeInbox(env, inboxId);
      stats.disabledUserInboxesDeleted += 1;
    } catch (err) {
      log("error", "cleanup disabled-user inbox failed", {
        inboxId,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  // Pending attachment BLOBs past their retention TTL lose their bytes
  // (metadata + delivery state remain for inspection/resend-by-file-id).
  const retentionCutoff = new Date(
    now.getTime() - settings.attachmentRetentionSeconds * 1000,
  ).toISOString();
  try {
    const cleared = await db
      .prepare(
        "UPDATE attachments SET data = NULL, status = 'expired' WHERE status = 'pending' AND data IS NOT NULL AND created_at < ?",
      )
      .bind(retentionCutoff)
      .run();
    stats.expiredAttachmentBlobsCleared =
      (cleared.meta as { changes?: number } | undefined)?.changes ?? 0;
  } catch (err) {
    log("error", "cleanup attachment blobs failed", {
      error: err instanceof Error ? err.message : "unknown",
    });
  }

  stats.callbacksDeleted = await deleteExpiredCallbacks(env, nowIso, 500).catch(() => 0);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  stats.updatesDeleted = await deleteOldProcessedUpdates(env, weekAgo, 500).catch(() => 0);
  stats.outboxRowsDeleted = await deleteOldOutboxRows(env, weekAgo, 200).catch(() => 0);
  const windowCutoff = Math.floor(now.getTime() / 1000) - 3600;
  stats.rateLimitsDeleted = await deleteOldRateLimits(env, windowCutoff).catch(() => 0);

  // Legacy sessions table: no new rows are written; remove expired leftovers.
  try {
    const sess = await db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowIso).run();
    stats.sessionsDeleted = (sess.meta as { changes?: number } | undefined)?.changes ?? 0;
  } catch {
    stats.sessionsDeleted = 0;
  }

  log("info", "cleanup complete", { ...stats });
  return stats;
}
