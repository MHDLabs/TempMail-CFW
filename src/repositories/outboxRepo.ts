import { getDb } from "../storage/d1";
import type { Env, OutboxRow } from "../types/env";

export async function enqueueOutbox(
  env: Env,
  row: Omit<
    OutboxRow,
    "status" | "attempts" | "leased_until" | "lease_token" | "error" | "updated_at"
  >,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      `INSERT INTO notification_outbox
        (id, kind, inbox_id, message_id, attachment_id, chat_id, payload, status, attempts, next_attempt_at, leased_until, lease_token, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, NULL, NULL, ?, ?)`,
    )
    .bind(
      row.id,
      row.kind,
      row.inbox_id,
      row.message_id,
      row.attachment_id,
      row.chat_id,
      row.payload,
      row.next_attempt_at,
      row.created_at,
      row.created_at,
    )
    .run();
}

export async function claimDueOutbox(
  env: Env,
  nowIso: string,
  limit: number,
  chatId?: number,
): Promise<OutboxRow[]> {
  const db = getDb(env);
  const base = `SELECT id, kind, inbox_id, message_id, attachment_id, chat_id, payload, status, attempts, next_attempt_at, leased_until, lease_token, error, created_at, updated_at
     FROM notification_outbox
     WHERE ((status = 'pending' AND next_attempt_at <= ?)
        OR (status = 'processing' AND leased_until IS NOT NULL AND leased_until <= ?))`;
  const res =
    chatId === undefined
      ? await db
          .prepare(`${base} ORDER BY next_attempt_at ASC, created_at ASC LIMIT ?`)
          .bind(nowIso, nowIso, limit)
          .all<OutboxRow>()
      : await db
          .prepare(`${base} AND chat_id = ? ORDER BY next_attempt_at ASC, created_at ASC LIMIT ?`)
          .bind(nowIso, nowIso, chatId, limit)
          .all<OutboxRow>();
  return res.results ?? [];
}

/** True when a notify row for this message is still undelivered. */
export async function hasPendingNotify(env: Env, messageId: string): Promise<boolean> {
  const db = getDb(env);
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS c FROM notification_outbox WHERE kind = 'notify' AND message_id = ? AND status IN ('pending', 'processing')",
    )
    .bind(messageId)
    .first<{ c: number }>();
  return (row?.c ?? 0) > 0;
}

/** Atomic claim: only the worker whose UPDATE matches owns the row. */
export async function tryClaimRow(
  env: Env,
  id: string,
  leasedUntil: string,
  nowIso: string,
  leaseToken = crypto.randomUUID(),
): Promise<boolean> {
  const db = getDb(env);
  const result = await db
    .prepare(
      `UPDATE notification_outbox
       SET status = 'processing', leased_until = ?, lease_token = ?, updated_at = ?
       WHERE id = ? AND (status = 'pending' OR (status = 'processing' AND leased_until IS NOT NULL AND leased_until <= ?))`,
    )
    .bind(leasedUntil, leaseToken, nowIso, id, nowIso)
    .run();
  const changes = (result.meta as { changes?: number } | undefined)?.changes ?? 0;
  return changes > 0;
}

// prettier-ignore
export async function markOutboxDone(
  env: Env,
  id: string,
  nowIso: string,
  leaseToken: string,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "UPDATE notification_outbox SET status = 'done', leased_until = NULL, lease_token = NULL, error = NULL, updated_at = ? WHERE id = ? AND status = 'processing' AND lease_token = ?",
    )
    .bind(nowIso, id, leaseToken)
    .run();
}

// prettier-ignore
export async function markOutboxRetry(
  env: Env,
  id: string,
  attempts: number,
  nextAttemptAt: string,
  error: string,
  nowIso: string,
  leaseToken: string,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "UPDATE notification_outbox SET status = 'pending', leased_until = NULL, lease_token = NULL, attempts = ?, next_attempt_at = ?, error = ?, updated_at = ? WHERE id = ? AND status = 'processing' AND lease_token = ?",
    )
    .bind(attempts, nextAttemptAt, error.slice(0, 500), nowIso, id, leaseToken)
    .run();
}

// prettier-ignore
export async function markOutboxFailed(
  env: Env,
  id: string,
  attempts: number,
  error: string,
  nowIso: string,
  leaseToken: string,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "UPDATE notification_outbox SET status = 'failed', leased_until = NULL, lease_token = NULL, attempts = ?, error = ?, updated_at = ? WHERE id = ? AND status = 'processing' AND lease_token = ?",
    )
    .bind(attempts, error.slice(0, 500), nowIso, id, leaseToken)
    .run();
}

export async function resetOutboxRow(env: Env, id: string, nowIso: string): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "UPDATE notification_outbox SET status = 'pending', leased_until = NULL, lease_token = NULL, attempts = 0, next_attempt_at = ?, error = NULL, updated_at = ? WHERE id = ?",
    )
    .bind(nowIso, nowIso, id)
    .run();
}

export async function findOutboxById(env: Env, id: string): Promise<OutboxRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare(
        "SELECT id, kind, inbox_id, message_id, attachment_id, chat_id, payload, status, attempts, next_attempt_at, leased_until, lease_token, error, created_at, updated_at FROM notification_outbox WHERE id = ?",
      )
      .bind(id)
      .first<OutboxRow>()) ?? null
  );
}

export async function listOutbox(
  env: Env,
  status: OutboxRow["status"],
  limit: number,
  offset: number,
): Promise<OutboxRow[]> {
  const db = getDb(env);
  const res = await db
    .prepare(
      `SELECT id, kind, inbox_id, message_id, attachment_id, chat_id, payload, status, attempts, next_attempt_at, leased_until, lease_token, error, created_at, updated_at
       FROM notification_outbox WHERE status = ? ORDER BY next_attempt_at ASC, created_at ASC LIMIT ? OFFSET ?`,
    )
    .bind(status, limit, offset)
    .all<OutboxRow>();
  return res.results ?? [];
}

export async function countOutboxByStatus(env: Env): Promise<Record<OutboxRow["status"], number>> {
  const db = getDb(env);
  const res = await db
    .prepare("SELECT status, COUNT(*) AS c FROM notification_outbox GROUP BY status")
    .all<{ status: OutboxRow["status"]; c: number }>();
  const out: Record<OutboxRow["status"], number> = {
    pending: 0,
    processing: 0,
    done: 0,
    failed: 0,
  };
  for (const row of res.results ?? []) out[row.status] = row.c;
  return out;
}

/** Remove terminal rows older than the given cutoff (bounded, idempotent). */
export async function deleteOldOutboxRows(
  env: Env,
  cutoffIso: string,
  limit: number,
): Promise<number> {
  const db = getDb(env);
  const result = await db
    .prepare(
      `DELETE FROM notification_outbox WHERE id IN (
         SELECT id FROM notification_outbox
         WHERE status IN ('done', 'failed') AND updated_at < ?
         ORDER BY updated_at ASC LIMIT ?
       )`,
    )
    .bind(cutoffIso, limit)
    .run();
  return (result.meta as { changes?: number } | undefined)?.changes ?? 0;
}
