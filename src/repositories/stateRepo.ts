import { getDb } from "../storage/d1";
import type { Env } from "../types/env";

/** Telegram update deduplication. Returns true when this update_id is new. */
// prettier-ignore
export async function claimUpdate(env: Env, updateId: number): Promise<boolean> {
  const db = getDb(env);
  try {
    await db
      .prepare("INSERT INTO processed_updates (update_id, received_at) VALUES (?, ?)")
      .bind(updateId, new Date().toISOString())
      .run();
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (
      /unique constraint failed: processed_updates\.update_id|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(
        message,
      )
    ) {
      return false;
    }
    throw err;
  }
}

export async function releaseUpdateClaim(env: Env, updateId: number): Promise<void> {
  const db = getDb(env);
  await db.prepare("DELETE FROM processed_updates WHERE update_id = ?").bind(updateId).run();
}

export interface UiState {
  telegram_id: number;
  flow: string;
  step: string;
  data: Record<string, unknown>;
  message_id: number | null;
  message_kind: string | null;
  updated_at: string;
}

export async function getUiState(env: Env, telegramId: number): Promise<UiState | null> {
  const db = getDb(env);
  const row = await db
    .prepare(
      "SELECT telegram_id, flow, step, data, message_id, message_kind, updated_at FROM ui_state WHERE telegram_id = ?",
    )
    .bind(telegramId)
    .first<{
      telegram_id: number;
      flow: string;
      step: string;
      data: string;
      message_id: number | null;
      message_kind: string | null;
      updated_at: string;
    }>();
  if (!row) return null;
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(row.data) as Record<string, unknown>;
  } catch {
    data = {};
  }
  return { ...row, data };
}

export async function setUiState(
  env: Env,
  telegramId: number,
  state: {
    flow: string;
    step: string;
    data: Record<string, unknown>;
    messageId?: number | null;
    messageKind?: string | null;
  },
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "INSERT INTO ui_state (telegram_id, flow, step, data, message_id, message_kind, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(telegram_id) DO UPDATE SET flow = excluded.flow, step = excluded.step, data = excluded.data, message_id = excluded.message_id, message_kind = excluded.message_kind, updated_at = excluded.updated_at",
    )
    .bind(
      telegramId,
      state.flow,
      state.step,
      JSON.stringify(state.data),
      state.messageId ?? null,
      state.messageKind ?? null,
      new Date().toISOString(),
    )
    .run();
}

/** Update only the stored dashboard message reference, keeping flow/step/data. */
export async function setDashboardMessage(
  env: Env,
  telegramId: number,
  messageId: number,
  messageKind: "rich" | "std",
): Promise<void> {
  const existing = await getUiState(env, telegramId);
  if (existing) {
    await setUiState(env, telegramId, {
      flow: existing.flow,
      step: existing.step,
      data: existing.data,
      messageId,
      messageKind,
    });
  } else {
    await setUiState(env, telegramId, {
      flow: "idle",
      step: "idle",
      data: {},
      messageId,
      messageKind,
    });
  }
}

export async function clearUiState(env: Env, telegramId: number): Promise<void> {
  const db = getDb(env);
  await db.prepare("DELETE FROM ui_state WHERE telegram_id = ?").bind(telegramId).run();
}

export interface CallbackRow {
  id: string;
  owner_id: number;
  kind: string;
  payload: Record<string, unknown>;
  created_at: string;
  expires_at: string;
}

export async function createCallback(
  env: Env,
  input: {
    id: string;
    ownerId: number;
    kind: string;
    payload: Record<string, unknown>;
    ttlSeconds: number;
  },
): Promise<string> {
  const db = getDb(env);
  const now = Date.now();
  await db
    .prepare(
      "INSERT INTO callbacks (id, owner_id, kind, payload, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(
      input.id,
      input.ownerId,
      input.kind,
      JSON.stringify(input.payload),
      new Date(now).toISOString(),
      new Date(now + input.ttlSeconds * 1000).toISOString(),
    )
    .run();
  return input.id;
}

export async function findCallback(env: Env, id: string): Promise<CallbackRow | null> {
  const db = getDb(env);
  const row = await db
    .prepare(
      "SELECT id, owner_id, kind, payload, created_at, expires_at FROM callbacks WHERE id = ?",
    )
    .bind(id)
    .first<{
      id: string;
      owner_id: number;
      kind: string;
      payload: string;
      created_at: string;
      expires_at: string;
    }>();
  if (!row) return null;
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payload) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return { ...row, payload };
}

export async function deleteCallback(env: Env, id: string): Promise<void> {
  const db = getDb(env);
  await db.prepare("DELETE FROM callbacks WHERE id = ?").bind(id).run();
}

export async function deleteExpiredCallbacks(
  env: Env,
  nowIso: string,
  limit: number,
): Promise<number> {
  const db = getDb(env);
  const result = await db
    .prepare(
      "DELETE FROM callbacks WHERE id IN (SELECT id FROM callbacks WHERE expires_at <= ? ORDER BY expires_at ASC LIMIT ?)",
    )
    .bind(nowIso, limit)
    .run();
  return (result.meta as { changes?: number } | undefined)?.changes ?? 0;
}

export async function deleteOldProcessedUpdates(
  env: Env,
  cutoffIso: string,
  limit: number,
): Promise<number> {
  const db = getDb(env);
  const result = await db
    .prepare(
      "DELETE FROM processed_updates WHERE update_id IN (SELECT update_id FROM processed_updates WHERE received_at < ? ORDER BY received_at ASC LIMIT ?)",
    )
    .bind(cutoffIso, limit)
    .run();
  return (result.meta as { changes?: number } | undefined)?.changes ?? 0;
}

/**
 * Fixed-window rate limit in D1. Returns true when the action is allowed
 * (and records the hit); false when the window is exhausted.
 */
export async function checkRateLimit(
  env: Env,
  userKey: string,
  action: string,
  limit: number,
  windowSeconds: number,
  nowMs = Date.now(),
): Promise<boolean> {
  const db = getDb(env);
  const windowStart = Math.floor(nowMs / 1000 / windowSeconds) * windowSeconds;
  const row = await db
    .prepare("SELECT count FROM rate_limits WHERE user_key = ? AND action = ? AND window_start = ?")
    .bind(userKey, action, windowStart)
    .first<{ count: number }>();
  if (row && row.count >= limit) return false;
  if (row) {
    await db
      .prepare(
        "UPDATE rate_limits SET count = count + 1 WHERE user_key = ? AND action = ? AND window_start = ?",
      )
      .bind(userKey, action, windowStart)
      .run();
  } else {
    await db
      .prepare(
        "INSERT INTO rate_limits (user_key, action, window_start, count) VALUES (?, ?, ?, 1)",
      )
      .bind(userKey, action, windowStart)
      .run();
  }
  return true;
}

export async function deleteOldRateLimits(env: Env, cutoffWindowStart: number): Promise<number> {
  const db = getDb(env);
  const result = await db
    .prepare("DELETE FROM rate_limits WHERE window_start < ?")
    .bind(cutoffWindowStart)
    .run();
  return (result.meta as { changes?: number } | undefined)?.changes ?? 0;
}
